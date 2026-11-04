import ThnkFrame from "@/components/ThnkFrame";

export const metadata = { title: "Social", robots: { index: false, follow: false } };

export default function AdminSocial() {
  return <ThnkFrame view="review" title="Social" sub="This week's posts from THNK Social. Approve, edit or skip them here; the calendar and brand photos are in the tabs inside." />;
}
