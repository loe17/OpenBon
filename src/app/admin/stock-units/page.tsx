import { redirect } from 'next/navigation';

export default function StockUnitsRedirectPage() {
  redirect('/admin/inventory?tab=stock-units');
}
