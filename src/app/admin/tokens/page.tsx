import { redirect } from 'next/navigation';

export default function TokensRedirectPage() {
  redirect('/admin/cashbook?tab=tokens');
}
