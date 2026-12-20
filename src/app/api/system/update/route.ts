import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import { APP_VERSION, GITHUB_REPO_URL } from '@/lib/version';
import { compareSemver } from '@/lib/version-compare';
import { requireAdmin } from '@/lib/admin-guard';
import { requireApiAuth } from '@/lib/api-guard';
import os from 'os';
import { getDiskSpace } from '@/lib/disk-space';

const execAsync = promisify(exec);
const projectRoot = process.cwd();

/**
 * M6.1 Shell-freie Git-Ausfuehrung: execFile() ohne Shell macht Command
 * Injection ueber Referenz-/Tag-Namen strukturell unmoeglich (Argument-
 * Grenzen sind hier hart - ein "master; rm -rf /" waere schlicht ein
 * unbekannter Refname und nicht mehr eine neue Kommandokette).
 */
function runGit(args: string[], timeoutMs = 30000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      args,
      {
        cwd: projectRoot,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024 * 5,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          const errWithMeta = error as Error & { stdout?: string; stderr?: string };
          errWithMeta.stdout = String(stdout ?? '');
          errWithMeta.stderr = String(stderr ?? '');
          reject(errWithMeta);
        } else {
          resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
        }
      }
    );
    child.unref?.();
  });
}

/** M6.1 Strenger Git-Refname (Tags/Branches ohne Meta-Zeichen). */
const SAFE_GIT_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;

let lastCpuSnapshot: { times: os.CpuInfo[]; timestamp: number } | null = null;

function getCpuUsage(): Promise<number> {
  const currentCpus = os.cpus();
  const now = Date.now();

  if (lastCpuSnapshot && (now - lastCpuSnapshot.timestamp) >= 150 && (now - lastCpuSnapshot.timestamp) <= 15000) {
    const prev = lastCpuSnapshot.times;
    let idleDiff = 0;
    let totalDiff = 0;
    for (let i = 0; i < Math.min(prev.length, currentCpus.length); i++) {
      const start = prev[i].times;
      const end = currentCpus[i].times;
      const idle = end.idle - start.idle;
      const total = (end.user - start.user) +
                    (end.nice - start.nice) +
                    (end.sys - start.sys) +
                    (end.irq - start.irq) +
                    idle;
      idleDiff += idle;
      totalDiff += total;
    }
    lastCpuSnapshot = { times: currentCpus, timestamp: now };
    const usage = totalDiff > 0 ? Math.round(((totalDiff - idleDiff) / totalDiff) * 100) : 0;
    return Promise.resolve(Math.min(100, Math.max(0, usage)));
  }

  return new Promise((resolve) => {
    const startCpus = currentCpus;
    setTimeout(() => {
      const endCpus = os.cpus();
      let idleDiff = 0;
      let totalDiff = 0;
      for (let i = 0; i < startCpus.length; i++) {
        const start = startCpus[i].times;
        const end = endCpus[i].times;
        const idle = end.idle - start.idle;
        const total = (end.user - start.user) +
                      (end.nice - start.nice) +
                      (end.sys - start.sys) +
                      (end.irq - start.irq) +
                      idle;
        idleDiff += idle;
        totalDiff += total;
      }
      lastCpuSnapshot = { times: endCpus, timestamp: Date.now() };
      const usage = totalDiff > 0 ? Math.round(((totalDiff - idleDiff) / totalDiff) * 100) : 0;
      resolve(Math.min(100, Math.max(0, usage)));
    }, 25);
  });
}

let cachedDiskSpace: ReturnType<typeof getDiskSpace> | null = null;
let lastDiskSpaceCheck = 0;

function getCachedDiskSpace(): ReturnType<typeof getDiskSpace> {
  const now = Date.now();
  if (cachedDiskSpace && now - lastDiskSpaceCheck < 10000) {
    return cachedDiskSpace;
  }
  cachedDiskSpace = getDiskSpace(projectRoot);
  lastDiskSpaceCheck = now;
  return cachedDiskSpace;
}

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    if (url.searchParams.get('metricsOnly') === '1' || url.searchParams.get('metricsOnly') === 'true') {
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const usedMem = Math.max(0, totalMem - freeMem);
      const usedPercentage = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;
      const formatMem = (bytes: number) => (bytes / (1024 * 1024 * 1024)).toFixed(1).replace('.', ',') + ' GB';
      const memory = {
        totalBytes: totalMem,
        freeBytes: freeMem,
        usedBytes: usedMem,
        usedPercentage,
        formattedTotal: formatMem(totalMem),
        formattedFree: formatMem(freeMem),
        formattedUsed: formatMem(usedMem),
      };

      const cpuUsagePercent = await getCpuUsage();
      const cpus = os.cpus();
      const cpu = {
        usedPercentage: cpuUsagePercent,
        cores: cpus.length,
        model: cpus[0]?.model ? cpus[0].model.trim() : 'Standard-CPU',
      };

      return NextResponse.json({
        uptime: Math.floor(process.uptime()),
        diskSpace: getCachedDiskSpace(),
        memory,
        cpu,
        serverTimestamp: Date.now(),
        serverTime: new Date().toISOString(),
      });
    }

    let localCommit = 'Unbekannt';
    let branch = 'master';
    let pendingCommits: string[] = [];

    let isNewRelease = false;
    let latestReleaseVersion: string | null = null;
    let latestReleaseName: string | null = null;
    let latestReleaseBody: string | null = null;
    let latestReleaseUrl: string | null = null;

    let availableTags: string[] = [];
    let officialReleases: string[] = [];
    // Diagnose: Warum wird ggf. kein Update gefunden (statt "neuester Stand" zu behaupten)?
    let updateCheckWarning: string | null = null;
    const checkNotes: string[] = [];
    try {
      const { stdout: tagOut } = await execAsync('git tag -l "v*" --sort=-v:refname', { cwd: projectRoot }).catch(() => ({ stdout: '' }));
      if (tagOut.trim()) {
        availableTags = tagOut.trim().split('\n').map((t) => t.trim()).filter(Boolean);
      }
    } catch {
      checkNotes.push('Lokale Tags konnten nicht gelesen werden.');
    }

    // 1. Prüfe offizielle GitHub Releases & Tags via GitHub API
    try {
      const ghReleasesRes = await fetch('https://api.github.com/repos/loe17/OpenBon/releases?per_page=100', {
        headers: { 'User-Agent': 'OpenBon-POS-System', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(12000),
      }).catch(() => null);

      if (ghReleasesRes && ghReleasesRes.ok) {
        const relData = await ghReleasesRes.json();
        if (Array.isArray(relData)) {
          officialReleases = relData
            .filter((r: any) => !r.draft && !r.prerelease)
            .map((r: any) => (r.tag_name || r.name || '').trim())
            .filter(Boolean);
        }
      }
    } catch {
      // ignore
    }

    try {
      const ghTagsRes = await fetch('https://api.github.com/repos/loe17/OpenBon/tags?per_page=100', {
        headers: { 'User-Agent': 'OpenBon-POS-System', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(15000),
      });

      if (ghTagsRes.ok) {
        const remaining = ghTagsRes.headers.get('x-ratelimit-remaining');
        if (remaining !== null && Number(remaining) <= 5) {
          checkNotes.push(`GitHub-API-Limit fast aufgebraucht (noch ${remaining}).`);
        }
        const tagsData = await ghTagsRes.json();
        if (Array.isArray(tagsData) && tagsData.length > 0) {
          const apiTags = tagsData.map((t: any) => t.name).filter(Boolean);
          // Kombiniere und dedupliziere Tags (API zuerst = neueste oben)
          availableTags = Array.from(new Set([...apiTags, ...availableTags]));

          const sorted = tagsData
            .map((t: any) => (t.name || '').replace(/^v/i, ''))
            .filter((v: string) => /^\d+\.\d+\.\d+/.test(v))
            .sort((a: string, b: string) => compareSemver(b, a));

          if (sorted.length > 0) {
            const topTag = sorted[0];
            latestReleaseVersion = topTag;
            latestReleaseName = `Release v${topTag}`;
            latestReleaseUrl = `https://github.com/loe17/OpenBon/releases/tag/v${topTag}`;

            if (compareSemver(topTag, APP_VERSION) > 0) {
              isNewRelease = true;
            }
          }
        }
      } else if (ghTagsRes.status === 403 || ghTagsRes.status === 429) {
        const resetAt = ghTagsRes.headers.get('x-ratelimit-reset');
        const when = resetAt ? new Date(Number(resetAt) * 1000).toLocaleTimeString('de-DE') : 'unbekannt';
        updateCheckWarning = `GitHub-API-Limit erreicht (HTTP ${ghTagsRes.status}, frei ab ca. ${when}). Lokale Prüfung läuft trotzdem.`;
      } else {
        checkNotes.push(`GitHub-API antwortete HTTP ${ghTagsRes.status} – nur lokale Prüfung möglich.`);
      }
    } catch (err) {
      checkNotes.push(
        err instanceof Error && err.name === 'TimeoutError'
          ? 'GitHub-API Zeitüberschreitung (15s) – evtl. kein Internet/DNS.'
          : 'GitHub-API nicht erreichbar (offline?) – nur lokale Prüfung möglich.'
      );
    }

    // 1b. Lokale Tags aktualisieren (fetch --tags, sonst kennt die Box nur alte Tags)
    try {
      await runGit(['fetch', 'origin', '--tags', '--force'], 15000).catch(() => ({ stdout: '' }));
      const { stdout: tagOut2 } = await execAsync('git tag -l "v*" --sort=-v:refname', { cwd: projectRoot }).catch(() => ({ stdout: '' }));
      if (tagOut2.trim()) {
        const localTags = tagOut2.trim().split('\n').map((t) => t.trim()).filter(Boolean);
        availableTags = Array.from(new Set([...availableTags, ...localTags]));
        // Fallback falls API tot: neuestes lokales Tag als Vergleich
        if (!latestReleaseVersion && localTags.length > 0) {
          const topLocal = localTags[0].replace(/^v/i, '');
          if (/^\d+\.\d+\.\d+/.test(topLocal)) {
            latestReleaseVersion = topLocal;
            latestReleaseName = `Release v${topLocal} (lokal)`;
            latestReleaseUrl = `https://github.com/loe17/OpenBon/releases/tag/v${topLocal}`;
            checkNotes.push('Vergleich gegen lokale Tags (API unerreichbar).');
            if (compareSemver(topLocal, APP_VERSION) > 0) {
              isNewRelease = true;
            }
          }
        }
      }
    } catch {
      checkNotes.push('Tag-Abgleich via Git fehlgeschlagen (kein Remote/offline?).');
    }

    // Sortiere alle Tags absteigend nach SemVer (neueste Version immer oben)
    availableTags = Array.from(new Set(availableTags)).sort((a, b) => {
      const vA = a.replace(/^v/i, '');
      const vB = b.replace(/^v/i, '');
      return compareSemver(vB, vA);
    });

    let gitCheckFailed = false;

    // 2. Prüfe Git-Commits auf master (detached HEAD abfangen: dann origin/master vergleichen)
    try {
      const { stdout: bOut } = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: projectRoot });
      branch = bOut.trim();
      if (branch === 'HEAD') {
        branch = 'master';
        checkNotes.push('Detached HEAD (Tag ausgecheckt) – vergleiche gegen origin/master.');
      }

      const { stdout: cOut } = await execAsync('git rev-parse --short HEAD', { cwd: projectRoot });
      localCommit = cOut.trim();

      // M6.1: 'safe.directory *' global entfernt (maschinenweite Nebenwirkung).
      // Der Projektordner ist der laufende Prozess-CWD und gilt per se als safe.

      // Fetch from remote (mit Tags, damit Tag-Checkout danach nicht erneut laden muss)
      await runGit(['fetch', 'origin', 'master', '--tags'], 15000).catch(() => ({ stdout: '' }));

      // Branchname vom Server selbst - trotzdem hart eingegrenzt
      const safeBranch = SAFE_GIT_REF_RE.test(branch) ? branch : 'master';
      const { stdout: diffOut } = await runGit(['log', `HEAD..origin/${safeBranch}`, '--oneline'], 4000).catch(() => ({ stdout: '' }));

      if (diffOut.trim()) {
        pendingCommits = diffOut.trim().split('\n');
      }
    } catch {
      gitCheckFailed = true;
      checkNotes.push('Git-Commit-Vergleich fehlgeschlagen (kein .git/Remote?).');
    }

    const hasUpdate = isNewRelease || pendingCommits.length > 0;
    const updateType: 'RELEASE' | 'HOTFIX' | 'NONE' = isNewRelease
      ? 'RELEASE'
      : pendingCommits.length > 0
      ? 'HOTFIX'
      : 'NONE';

    // Ein Detached HEAD oder lokale Info-Notizen sind keine Fehler.
    // Wenn GitHub-API ein temporäres Abfragelimit meldet (403/429), aber der Git-Check erfolgreich war,
    // gilt das System dennoch als aktuell und nicht als unvollständig fehlgeschlagen.
    const isRateLimited = updateCheckWarning !== null && (updateCheckWarning.includes('403') || updateCheckWarning.includes('429'));
    const checkIncomplete = !hasUpdate && ((updateCheckWarning !== null && !isRateLimited) || (gitCheckFailed && availableTags.length === 0));
    let remoteStatus = checkIncomplete
      ? 'Update-Prüfung unvollständig – bitte erneut prüfen'
      : isRateLimited && !hasUpdate
      ? 'System ist auf dem neuesten Stand (Online-Prüfung pausiert kurz wegen GitHub-Limit)'
      : 'System ist auf dem neuesten Stand';
    if (updateType === 'RELEASE') {
      remoteStatus = `Neues offizielles Release v${latestReleaseVersion} verfügbar`;
    } else if (updateType === 'HOTFIX') {
      remoteStatus = `${pendingCommits.length} neue(r) Hotfix-Commit(s) verfügbar`;
    }

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const usedPercentage = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;
    const formatMem = (bytes: number) => (bytes / (1024 * 1024 * 1024)).toFixed(1).replace('.', ',') + ' GB';
    const memory = {
      totalBytes: totalMem,
      freeBytes: freeMem,
      usedBytes: usedMem,
      usedPercentage,
      formattedTotal: formatMem(totalMem),
      formattedFree: formatMem(freeMem),
      formattedUsed: formatMem(usedMem),
    };

    const cpuUsagePercent = await getCpuUsage();
    const cpus = os.cpus();
    const cpu = {
      usedPercentage: cpuUsagePercent,
      cores: cpus.length,
      model: cpus[0]?.model ? cpus[0].model.trim() : 'Standard-CPU',
    };

    return NextResponse.json({
      system: 'OpenBon',
      version: APP_VERSION,
      repoUrl: GITHUB_REPO_URL,
      branch,
      localCommit,
      remoteStatus,
      hasUpdate,
      updateType,
      isNewRelease,
      latestReleaseVersion,
      latestReleaseName,
      latestReleaseBody,
      latestReleaseUrl,
      availableTags,
      officialReleases,
      pendingCommits,
      updateCheckWarning,
      checkNotes,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      uptime: Math.floor(process.uptime()),
      diskSpace: getDiskSpace(projectRoot),
      memory,
      cpu,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const { action, customCommand, targetVersion, targetType } = body;

    if (action === 'RESTART' || (action === 'EXEC' && /restart|reboot|systemctl restart/i.test(customCommand || ''))) {
      setTimeout(() => {
        console.log('[RESTART] Server wird durch Benutzerbefehl neu gestartet...');
        process.exit(0);
      }, 1000);

      return NextResponse.json({
        success: true,
        command: customCommand || 'restart',
        stdout: '[SYSTEM] Server-Prozess beendet sich kontrolliert. Der systemd-Dienst startet den Server in 1-2 Sekunden neu...',
        stderr: '',
        duration: 50,
        restart: true,
      });
    }

    if (action === 'EXEC') {
      if (!customCommand || typeof customCommand !== 'string') {
        return NextResponse.json({ error: 'Befehl fehlt' }, { status: 400 });
      }

      const trimmed = customCommand.trim();
      // Gehärtet: nur exakte Allowlist, kein Regex mit diff/upload-pack, kein Shell-Exec
      const ALLOWED_COMMANDS: Record<string, string[]> = {
        'git status': ['status'],
        'git log': ['log', '-n', '10'],
        'git log -n 5': ['log', '-n', '5'],
        'git log -n 10': ['log', '-n', '10'],
        'git fetch origin master': ['fetch', 'origin', 'master'],
        'git stash': ['stash'],
        'df -h': [],
        'free -m': [],
      };

      if (/[;&|`$()\n\r><]/.test(trimmed) || trimmed.includes('upload-pack') || trimmed.includes('protocol.ext')) {
        return NextResponse.json(
          {
            success: false,
            command: trimmed,
            stdout: '',
            stderr: '[SICHERHEITSHINWEIS] Shell-Chaining und Steuerzeichen sind unzulässig.',
            error: 'Ungültige Steuerzeichen im Befehl',
          },
          { status: 403 }
        );
      }

      const gitArgs = ALLOWED_COMMANDS[trimmed];
      if (gitArgs === undefined) {
        return NextResponse.json(
          {
            success: false,
            command: trimmed,
            stdout: '',
            stderr: `[SICHERHEITSHINWEIS] Der Befehl "${trimmed}" ist nicht erlaubt. Mutierende Befehle (pull/reset/checkout/install/build) nur über INSTALL_UPDATE mit Admin-TAN.`,
            error: 'Befehl nicht erlaubt',
          },
          { status: 403 }
        );
      }

      const startTime = Date.now();
      try {
        let stdout = '';
        let stderr = '';
        if (trimmed.startsWith('git ')) {
          const r = await runGit(gitArgs);
          stdout = r.stdout;
          stderr = r.stderr;
        } else {
          const { execFile: execFileAsync } = await import('child_process');
          const { promisify: p } = await import('util');
          const ef = p(execFileAsync);
          const bin = trimmed === 'df -h' ? 'df' : 'free';
          const args = trimmed === 'df -h' ? ['-h'] : ['-m'];
          const r = (await ef(bin, args, { cwd: projectRoot, timeout: 10000 })) as { stdout: string; stderr: string };
          stdout = String(r.stdout || '');
          stderr = String(r.stderr || '');
        }

        const duration = Date.now() - startTime;
        return NextResponse.json({
          success: true,
          command: trimmed,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
          duration,
        });
      } catch (err) {
        const execErr = err as { stdout?: string; stderr?: string };
        return NextResponse.json({
          success: false,
          command: customCommand,
          stdout: execErr.stdout ? execErr.stdout.trim() : '',
          stderr: execErr.stderr
            ? execErr.stderr.trim()
            : err instanceof Error
              ? err.message
              : String(err),
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (action === 'INSTALL_UPDATE') {
      const g = globalThis as typeof globalThis & { __openbonUpdateInProgress?: boolean };
      if (g.__openbonUpdateInProgress) {
        return NextResponse.json(
          { error: 'Ein System-Update läuft bereits. Bitte warten Sie bis zum Abschluss.' },
          { status: 409 }
        );
      }
      g.__openbonUpdateInProgress = true;
      const logs: string[] = [];
      const startTime = Date.now();
      // M6.1: Ziel hart validieren - frueher ungeprueft in Shell-Templates
      // interpoliert (Command Injection / willkuerlicher Ref-Wechsel).
      const rawTarget = typeof targetVersion === 'string' ? targetVersion.trim() : '';
      const target = rawTarget || 'master';
      if (!SAFE_GIT_REF_RE.test(target)) {
        g.__openbonUpdateInProgress = false;
        return NextResponse.json(
          { error: 'Ungültiger Zielname für das Update (erlaubt sind einfache Tag-/Branch-Namen).' },
          { status: 400 }
        );
      }
      if (targetType !== undefined && targetType !== null && !['TAG', 'BRANCH'].includes(String(targetType))) {
        g.__openbonUpdateInProgress = false;
        return NextResponse.json(
          { error: 'Ungültiger targetType (erlaubt: TAG oder BRANCH).' },
          { status: 400 }
        );
      }
      const effectiveTargetType = targetType || (target.startsWith('v') ? 'TAG' : 'BRANCH');

      const disk = getDiskSpace(projectRoot);
      logs.push(`[SYSTEM] Festplattenspeicher: ${disk.formattedFree} frei von ${disk.formattedTotal} (${disk.usedPercentage}% belegt)`);

      if (!disk.isSufficient) {
        logs.push(`[WARNUNG] Geringer Speicherplatz (${disk.formattedFree} frei, mindestens ${disk.minRequiredMb} MB empfohlen). Bereinige temporäre Build-Caches vorab...`);
        try {
          const fs = await import('fs');
          const path = await import('path');
          const cacheDir = path.join(projectRoot, '.next', 'cache');
          if (fs.existsSync(cacheDir)) {
            fs.rmSync(cacheDir, { recursive: true, force: true });
          }
          const backupDir = path.join(projectRoot, 'prisma', 'backups');
          if (fs.existsSync(backupDir)) {
            const files = fs.readdirSync(backupDir)
              .filter((f) => f.endsWith('.db'))
              .map((f) => ({ name: f, path: path.join(backupDir, f), time: fs.statSync(path.join(backupDir, f)).mtimeMs }))
              .sort((a, b) => b.time - a.time);
            for (let i = 2; i < files.length; i++) {
              fs.unlinkSync(files[i].path);
            }
          }
        } catch {}
      }

      try {
        logs.push('[0/4] Erstelle Sicherheits-Backup vor dem Update...');
        try {
          const { createDatabaseBackup } = await import('@/lib/backup-scheduler');
          const backupPath = await createDatabaseBackup();
          if (backupPath) {
            logs.push(`[BACKUP] Sicherheits-Snapshot erstellt: ${backupPath}`);
          }
        } catch (bErr) {
          logs.push(`[HINWEIS] Vorab-Backup übersprungen: ${bErr}`);
        }

        logs.push(`[1/4] Lade neuesten Code von GitHub & checke "${target}" aus...`);
        // Hole alle Tags und Branches sauber vom Remote
        await runGit(['fetch', '--all', '--tags', '--force', '--prune', 'origin'], 45000).catch(() =>
          runGit(['fetch', 'origin', 'master', '--tags', '--force'], 30000).catch(() => ({ stdout: '' }))
        );

        if (target.startsWith('v') || effectiveTargetType === 'TAG') {
          try {
            const { stdout: coOut } = await runGit(['checkout', '-f', target], 25000);
            logs.push(coOut.trim() || `Erfolgreich auf Tag ${target} gewechselt.`);
          } catch {
            try {
              const { stdout: coOut2 } = await runGit(['checkout', '-f', `tags/${target}`], 25000);
              logs.push(coOut2.trim() || `Erfolgreich auf ${target} gewechselt.`);
            } catch {
              // Tag gezielt fetchen falls noch nicht im lokalen Refspace
              await runGit(['fetch', 'origin', `refs/tags/${target}:refs/tags/${target}`, '--force'], 35000).catch(() => ({ stdout: '' }));
              const { stdout: coOut3 } = await runGit(['checkout', '-f', target], 25000);
              logs.push(coOut3.trim() || `Erfolgreich auf ${target} gewechselt.`);
            }
          }
        } else if (target === 'master' || effectiveTargetType === 'BRANCH') {
          await runGit(['checkout', '-f', target], 25000);
          const { stdout: resetOut } = await runGit(['reset', '--hard', `origin/${target}`], 25000);
          logs.push(resetOut.trim() || `Codebasis erfolgreich auf origin/${target} aktualisiert.`);
        } else {
          const { stdout: coOut } = await runGit(['checkout', '-f', target], 25000);
          logs.push(coOut.trim() || `Erfolgreich auf ${target} gewechselt.`);
        }

        logs.push('[2/4] Aktualisiere Abhängigkeiten (npm install)...');
        let npmOut = '';
        try {
          const res = await execAsync('npm install --production=false --no-audit --no-fund --no-engine-strict', {
            cwd: projectRoot,
            timeout: 120000,
          });
          npmOut = res.stdout;
        } catch (npmErr) {
          logs.push('[HINWEIS] Dev-Abhängigkeiten konnten nicht vollständig installiert werden, versuche Produktiv-Installation (--omit=dev)...');
          const res = await execAsync('npm install --omit=dev --no-audit --no-fund --no-engine-strict', {
            cwd: projectRoot,
            timeout: 120000,
          });
          npmOut = res.stdout;
        }
        logs.push(npmOut.trim() || 'Abhängigkeiten aktuell.');

        logs.push('[3/4] Aktualisiere Datenbankschema (prisma db push)...');
        const pathMod = await import('path');
        const fsMod = await import('fs');
        const { resolveDbFile } = await import('@/lib/db');
        const absDbFile = resolveDbFile();
        const effectiveDbUrl = `file:${absDbFile.replace(/\\/g, '/')}`;
        const pushEnv = {
          cwd: projectRoot,
          timeout: 45000,
          env: { ...process.env, DATABASE_URL: effectiveDbUrl },
        };

        // Automatisches Ausführen von Float->Cent Rettungsskripten vor dem Abgleich
        const migScript = pathMod.join(projectRoot, 'scripts', 'migrate-v0417-cent.js');
        if (fsMod.existsSync(migScript)) {
          logs.push('[SCHEMA] Führe Datenrettung (Float -> Cent) vorab aus...');
          try {
            const { stdout: mOut } = await execAsync(`node "${migScript}"`, pushEnv);
            logs.push(mOut.trim() || 'Datenrettung abgeschlossen.');
          } catch (mErr: any) {
            logs.push(`[HINWEIS] Migration vorab: ${String(mErr?.stdout || mErr?.message || mErr).slice(0, 300)}`);
          }
        }

        await execAsync('npx prisma generate', pushEnv).catch(() => {});

        // N2.3: Kein stiller Datenverlust im Update-Pfad - gleiche Regel wie
        // bei den Startskripten: normaler Abgleich zuerst, Data-Loss nur mit
        // expliziter Freigabe OPENBON_ALLOW_DATA_LOSS=1.
        let dbPushFailed = false;
        let dbPushOutput = '';
        try {
          const { stdout } = await execAsync('npx prisma db push --skip-generate', pushEnv);
          logs.push(String(stdout).trim() || 'Datenbankschema aktuell.');
        } catch (pushErr) {
          dbPushFailed = true;
          dbPushOutput = String((pushErr as any).stdout || '') + String((pushErr as any).stderr || '') + String((pushErr as { message?: string }).message || '');
        }

        if (dbPushFailed) {
          if (/data loss/i.test(dbPushOutput)) {
            if (process.env.OPENBON_ALLOW_DATA_LOSS === '1' || body?.allowDataLoss === true) {
              logs.push('[WARNUNG] Freigabe aktiv - Schema-Abgleich MIT Datenverlustrisiko wird ausgefuehrt...');
              const { stdout } = await execAsync('npx prisma db push --accept-data-loss --skip-generate', pushEnv);
              logs.push(String(stdout).trim() || 'Schema-Abgleich abgeschlossen.');
            } else {
              throw new Error(
                'SCHEMA-DATA-LOSS-GATE: Der neue Code erfordert Schemaaenderungen, die bestehende Daten verlieren wuerden.\n' +
                  'Nichts wurde veraendert. Sicherung erstellen und anschliessend den Start der neuen Version einmal\n' +
                  'mit OPENBON_ALLOW_DATA_LOSS=1 freigeben (siehe docs/BETRIEB_FLAGS.md), dann Update wiederholen.'
              );
            }
          } else {
            throw new Error(
              `Datenbank-Abgleich fehlgeschlagen:\n${dbPushOutput.slice(0, 800)}`
            );
          }
        }

        logs.push('[4/4] Kompiliere Produktions-Build (npm run build)...');
        
        // Speicherplatz freigeben vor dem Bauen (verhindert ENOSPC auf kleinen Speichern / Raspberry Pi)
        try {
          const fs = await import('fs');
          const path = await import('path');
          const cacheDir = path.join(projectRoot, '.next', 'cache');
          if (fs.existsSync(cacheDir)) {
            fs.rmSync(cacheDir, { recursive: true, force: true });
          }
          const backupDir = path.join(projectRoot, 'prisma', 'backups');
          if (fs.existsSync(backupDir)) {
            const files = fs.readdirSync(backupDir)
              .filter((f) => f.endsWith('.db'))
              .map((f) => ({ name: f, path: path.join(backupDir, f), time: fs.statSync(path.join(backupDir, f)).mtimeMs }))
              .sort((a, b) => b.time - a.time);
            for (let i = 3; i < files.length; i++) {
              fs.unlinkSync(files[i].path);
            }
          }
        } catch {}

        const { stdout: buildOut } = await execAsync('npm run build', {
          cwd: projectRoot,
          timeout: 300000,
          maxBuffer: 1024 * 1024 * 10,
          env: {
            ...process.env,
            NODE_OPTIONS: '--max-old-space-size=2048',
            NEXT_TELEMETRY_DISABLED: '1',
            DATABASE_URL: process.env.DATABASE_URL || 'file:./prisma/dev.db',
          },
        });
        logs.push(buildOut.trim() || 'Build erfolgreich erstellt.');

        const duration = Math.round((Date.now() - startTime) / 1000);
        logs.push(`[ERFOLG] Update/Wechsel auf ${target} in ${duration}s abgeschlossen! Server startet automatisch neu...`);

        setTimeout(() => {
          console.log('[UPDATE] Server startet neu, um die neue Version zu laden...');
          process.exit(0);
        }, 1500);

        await logSystemActionSafe(() => ({
          action: 'SYSTEM_UPDATE',
          category: 'SYSTEM',
          actor: auth.session.waiterName || auth.session.role,
          details: `Systemaktualisierung/Wechsel auf ${target} ausgefuehrt.`,
        }));

        return NextResponse.json({ success: true, logs: logs.join('\n\n'), restart: true });
      } catch (updateErr) {
        const errObj = updateErr as { stdout?: string; stderr?: string; message?: string };
        const details = [
          errObj.message,
          errObj.stderr ? `[STDERR]:\n${errObj.stderr}` : '',
          errObj.stdout ? `[STDOUT]:\n${errObj.stdout}` : '',
        ].filter(Boolean).join('\n\n');

        logs.push(`[FEHLER]: ${details || String(updateErr)}`);
        return NextResponse.json({ success: false, error: errObj.message || String(updateErr), logs: logs.join('\n\n') }, { status: 500 });
      } finally {
        g.__openbonUpdateInProgress = false;
      }
    }

    return NextResponse.json({ error: 'Unbekannte Aktion' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
