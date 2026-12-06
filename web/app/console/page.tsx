import SessionGate from "@/components/SessionGate";
import ConsoleView from "./ConsoleView";

export default function ConsolePage() {
  return (
    <SessionGate>
      <ConsoleView />
    </SessionGate>
  );
}
