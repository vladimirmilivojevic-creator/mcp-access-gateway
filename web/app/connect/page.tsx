import SessionGate from "@/components/SessionGate";
import ConnectView from "./ConnectView";

export default function ConnectPage() {
  return (
    <SessionGate>
      <ConnectView />
    </SessionGate>
  );
}
