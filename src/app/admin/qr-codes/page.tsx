import { redirect } from 'next/navigation';

export default function QrCodesRedirectPage() {
  redirect('/admin/devices?tab=qr');
}
