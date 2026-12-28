import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import ConnectionDot from "./ConnectionDot";

it("renders a connection dot", async () => {
  const screen = await render(<ConnectionDot reachable />);
  expect(screen.container.firstElementChild).not.toBeNull();
});
