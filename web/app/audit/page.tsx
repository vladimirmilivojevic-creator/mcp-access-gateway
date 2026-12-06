import SessionGate from "@/components/SessionGate";
import AuditView from "./AuditView";

export default function AuditPage() {
  return (
    <SessionGate>
      <AuditView />
    </SessionGate>
  );
}
