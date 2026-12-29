import { lazy } from "react";
import type { ClientGameModule } from "../../registry/GameRegistry";

const AtlasDropPlay = lazy(() =>
  import("./AtlasDropPlay").then((m) => ({ default: m.AtlasDropPlay }))
);

export const atlasDropClientModule: ClientGameModule = {
  id: "atlas-drop",
  PlayScreen: AtlasDropPlay,
};
