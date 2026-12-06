import SessionGate from "@/components/SessionGate";
import RegistryView from "./RegistryView";

export default function RegistryPage() {
  return (
    <SessionGate>
      <RegistryView />
    </SessionGate>
  );
}
