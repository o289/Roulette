import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GRAND_SEVEN_FACES } from "../../../../../shared/games/grand-seven/cards.ts";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { GrandSevenStage } from "../../../../games/grand-seven/presentation/grand-seven-stage.tsx";
import { createGrandSevenCards } from "../../../../games/grand-seven/scene/card-visual.ts";
import { sampleState } from "./sample.ts";

type Look = "front" | "back" | "gray";

/** 24種の札を並べて描く。札は本番の `createGrandSevenCards` で作る。 */
function CardSheet({ look }: { look: Look }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#10603F");
    const camera = new THREE.OrthographicCamera(-0.62, 0.62, 0.35, -0.35, 0.1, 5);
    camera.position.set(0, 2, 0);
    camera.lookAt(0, 0, 0);
    element.append(renderer.domElement);
    let disposed = false;
    let dispose = () => {};
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = element;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(width, height);
      const half = 0.62 * (height / width);
      camera.top = half;
      camera.bottom = -half;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    void createGrandSevenCards().then((factory) => {
      if (disposed) return factory.dispose();
      const cards = GRAND_SEVEN_FACES.map((face, i) => {
        const card = factory.create(face);
        card.object.position.set(((i % 8) - 3.5) * 0.14, 0, (Math.floor(i / 8) - 1) * 0.19);
        card.object.rotation.z = look === "back" ? Math.PI : 0;
        card.setGray(look === "gray");
        scene.add(card.object);
        return card;
      });
      dispose = () => {
        cards.forEach((card) => card.dispose());
        factory.dispose();
      };
      draw();
    });
    window.addEventListener("resize", draw);
    return () => {
      disposed = true;
      window.removeEventListener("resize", draw);
      dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [look]);
  return <div ref={host} style={{ position: "absolute", inset: 0, overflow: "hidden" }} />;
}

/** 「札」の確認画面。24種の表裏と灰色、席に置いた状態(2〜6人)を確かめる。 */
export default function NumberCardsDemo() {
  const [view, setView] = useState<Look | number>("front");
  return (
    <>
      <LabControls>
        {(
          [
            ["front", "表"],
            ["back", "裏"],
            ["gray", "灰色"],
          ] as const
        ).map(([value, label]) => (
          <button key={value} type="button" data-lab-play onClick={() => setView(value)}>
            {label}
          </button>
        ))}
        {[2, 3, 4, 5, 6].map((count) => (
          <button key={count} type="button" data-lab-play onClick={() => setView(count)}>
            席に置く({count}人)
          </button>
        ))}
      </LabControls>
      <main style={{ position: "relative", height: "100dvh" }}>
        {typeof view === "number" ? (
          <GrandSevenStage
            state={{ ...sampleState(view), gameId: `lab-${view}` }}
            onSeatAnchors={() => {}}
            onReady={() => {}}
            onFailure={() => {}}
          />
        ) : (
          <CardSheet look={view} />
        )}
      </main>
    </>
  );
}
