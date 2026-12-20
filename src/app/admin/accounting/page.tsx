import { redirect } from 'next/navigation';

export default function AccountingRedirectPage() {
  redirect('/admin/fiscal?tab=datev');
}
