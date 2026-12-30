import { imposterClientModule } from "../games/imposter";
import { wordChainClientModule } from "../games/wordchain";
import { stopwatchClientModule } from "../games/stopwatch";
import { triviaClientModule } from "../games/trivia";
import { logoClientModule } from "../games/logos";
import { emojiClientModule } from "../games/emoji";
import { flagClientModule } from "../games/flags";
import { spotClientModule } from "../games/spot";
import { higherLowerClientModule } from "../games/higherlower";
import { businessClientModule } from "../games/business";
import { dotsBoxesClientModule } from "../games/dotsboxes";
import { footballClientModule } from "../games/football";
import { carromClientModule } from "../games/carrom";
import { atlasDropClientModule } from "../games/atlasdrop";
import { registerClientGame } from "./GameRegistry";

/** Registers all enabled lazy-loaded client game modules. */
export function registerAllClientGames(): void {
  registerClientGame(imposterClientModule);
  registerClientGame(wordChainClientModule);
  registerClientGame(atlasDropClientModule);
  registerClientGame(stopwatchClientModule);
  registerClientGame(businessClientModule);
  registerClientGame(triviaClientModule);
  registerClientGame(logoClientModule);
  registerClientGame(emojiClientModule);
  registerClientGame(flagClientModule);
  registerClientGame(spotClientModule);
  registerClientGame(higherLowerClientModule);
  registerClientGame(dotsBoxesClientModule);
  registerClientGame(carromClientModule);
  registerClientGame(footballClientModule);
}

export * from "./GameRegistry";
