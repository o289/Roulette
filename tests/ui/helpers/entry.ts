import { fireEvent, screen } from "@testing-library/react";
import { vi } from "vite-plus/test";

/** 扉を開けて、受付の札が押せるようになるまで進む。 */
export async function goToReception(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: "VIP専用扉を開く" }));
  await vi.waitFor(
    () => {
      const create = screen.getByRole<HTMLButtonElement>("button", { name: "部屋を作成" });
      if (create.disabled) throw new Error("受付の札がまだ押せません");
    },
    { timeout: 5_000 },
  );
}
