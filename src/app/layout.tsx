import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SocketProvider } from '@/components/providers/socket-provider';
import { ThemeProvider } from '@/components/providers/theme-provider';
import Navbar from '@/components/navigation/navbar';
import TrainingWatermark from '@/components/ui/training-watermark';
import OfflineBanner from '@/components/ui/offline-banner';
import UpdateNoticeBar from '@/components/ui/update-notice-bar';
import { BroadcastAlertOverlay } from '@/components/notifications/broadcast-alert-overlay';
import { ToastProvider } from '@/components/ui/toast';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';

export const metadata: Metadata = {
  title: 'OpenBon - Kassensystem',
  description: 'Offenes Kassen- und Bestellsystem für Vereinsfeste und Gastronomie',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#020617',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de" className="dark h-full font-sans" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var validThemes = ['dark', 'light', 'speed', 'speed-light'];
                var theme = localStorage.getItem('openbon_theme');
                if (!theme || validThemes.indexOf(theme) === -1) theme = 'dark';
                var el = document.documentElement;
                el.classList.remove('dark', 'light', 'speed', 'speed-light');
                el.classList.add(theme);
                el.setAttribute('data-theme', theme);
              } catch (e) {}

              if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').catch(function() {});
                });
              }
            `,
          }}
        />
      </head>
      <body className="font-sans min-h-[100dvh] flex flex-col bg-slate-950 text-slate-100 antialiased transition-colors duration-200">
        <ThemeProvider>
          <ToastProvider>
            <ConfirmProvider>
              <SocketProvider>
                <OfflineBanner />
                <UpdateNoticeBar />
                <BroadcastAlertOverlay />
                <Navbar />
                <TrainingWatermark />
                <main className="flex-1 flex flex-col min-h-0">{children}</main>
              </SocketProvider>
            </ConfirmProvider>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
