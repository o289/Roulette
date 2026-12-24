import { useEffect, useState } from "react";
import { serverNow } from "../../../network/server-clock.ts";

export function MatchCountdown({ endsAt }: { endsAt: number }) {
  const remaining = () => Math.max(0, Math.ceil((endsAt - serverNow()) / 1000));
  const [seconds, setSeconds] = useState(remaining);

  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(remaining()), 200);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  return (
    <span role="timer" aria-label="BET受付の残り時間">
      {seconds} 秒
    </span>
  );
}
