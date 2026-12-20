import { redirect } from 'next/navigation';

export default function ProcurementRedirectPage() {
  redirect('/admin/inventory?tab=procurement');
}
