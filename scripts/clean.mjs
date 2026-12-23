import fs from "node:fs";

fs.rmSync(new URL("../dist/control-ui", import.meta.url), { recursive: true, force: true });
