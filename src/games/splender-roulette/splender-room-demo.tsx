import { useState } from "react";
import { splenderAreaAt } from "./splender-area.ts";
import SplenderTableDemo from "./table-demo.tsx";

export default function SplenderRoomDemo() {
  // 本番と同じく、開いた時の時刻で景色を決める。
  const [area] = useState(() => splenderAreaAt(new Date()));
  return <SplenderTableDemo room area={area} />;
}
