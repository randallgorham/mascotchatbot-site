import ThnkFrame from "@/components/ThnkFrame";

export const metadata = { title: "Mascot Chatbot", robots: { index: false, follow: false } };

export default function AdminMascot() {
  return <ThnkFrame view="mascot" title="Mascot Chatbot" sub="How visitors use the mascot on the public site: chats, typed or spoken, time on site, leads, and full conversations." />;
}
