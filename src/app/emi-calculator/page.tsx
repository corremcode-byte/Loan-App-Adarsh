import { connection } from 'next/server';
import EmiCalculatorContent from '@/components/home/EmiCalculatorContent';
import { homeOrgBrand } from '@/components/home/orgPages';

/** los.../emi-calculator : the home org's EMI calculator. */
export default async function EMICalculatorPage() {
  await connection();
  return <EmiCalculatorContent {...await homeOrgBrand()} />;
}
