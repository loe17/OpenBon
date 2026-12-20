import { redirect } from 'next/navigation';

export default function TapsRedirectPage() {
  redirect('/admin/inventory?tab=taps');
}
