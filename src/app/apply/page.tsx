import type { Metadata } from "next";
import ApplyPageForOrg from '@/components/apply/ApplyPageForOrg';

export const metadata: Metadata = { title: "Apply" };

/** /apply: the home org's apply form (HOME_ORG_SLUG, default "correm"; lib/homeOrg.ts). */
export default function ApplyPage() {
  return <ApplyPageForOrg />;
}
