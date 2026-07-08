import { AdvancedDynamicTexture, TextBlock, Rectangle, Control } from "@babylonjs/gui";

export class RoundHUD {
  private scoreText: TextBlock;
  private phaseText: TextBlock;
  private timerText: TextBlock;
  private moneyText: TextBlock;
  private banner: Rectangle;
  private bannerText: TextBlock;

  constructor(adt: AdvancedDynamicTexture) {
    // Score — top centre
    this.scoreText = new TextBlock("roundScore", "");
    this.scoreText.color = "white"; this.scoreText.fontSize = 22;
    this.scoreText.fontFamily = "monospace"; this.scoreText.fontWeight = "bold";
    this.scoreText.height = "30px";
    this.scoreText.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.scoreText.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    this.scoreText.paddingTop = "8px";
    adt.addControl(this.scoreText);

    // Phase + timer — below score
    this.phaseText = new TextBlock("roundPhase", "");
    this.phaseText.color = "#f0c040"; this.phaseText.fontSize = 13;
    this.phaseText.fontFamily = "monospace"; this.phaseText.height = "20px";
    this.phaseText.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.phaseText.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    this.phaseText.paddingTop = "42px";
    adt.addControl(this.phaseText);

    this.timerText = new TextBlock("roundTimer", "");
    this.timerText.color = "white"; this.timerText.fontSize = 20;
    this.timerText.fontFamily = "monospace"; this.timerText.fontWeight = "bold";
    this.timerText.height = "28px";
    this.timerText.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.timerText.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    this.timerText.paddingTop = "60px";
    adt.addControl(this.timerText);

    // Money — bottom left (next to health)
    this.moneyText = new TextBlock("money", "");
    this.moneyText.color = "#f0c040"; this.moneyText.fontSize = 18;
    this.moneyText.fontFamily = "monospace"; this.moneyText.fontWeight = "bold";
    this.moneyText.height = "24px";
    this.moneyText.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.moneyText.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.moneyText.paddingLeft   = "20px";
    this.moneyText.paddingBottom = "60px";
    adt.addControl(this.moneyText);

    // Mid-screen banner (round over, buy time, etc.)
    this.banner = new Rectangle("roundBanner");
    this.banner.width = "460px"; this.banner.height = "60px";
    this.banner.background = "rgba(10,12,18,0.88)";
    this.banner.color = "rgba(240,192,60,0.5)";
    this.banner.cornerRadius = 6; this.banner.thickness = 1.5;
    this.banner.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.banner.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.banner.top = "-120px";
    this.banner.isVisible = false;
    adt.addControl(this.banner);

    this.bannerText = new TextBlock("roundBannerText", "");
    this.bannerText.color = "white"; this.bannerText.fontSize = 20;
    this.bannerText.fontFamily = "monospace"; this.bannerText.fontWeight = "bold";
    this.banner.addControl(this.bannerText);
  }

  update(
    roundPhase: number,
    roundNumber: number,
    tScore: number,
    ctScore: number,
    maxRounds: number,
    roundTimer: number,
    buyTimer: number,
    money: number,
    roundWinner: string,
    roundEndReason: string,
  ) {
    if (roundPhase === 0) {
      this.scoreText.text = "";
      this.phaseText.text = "";
      this.timerText.text = "";
      this.moneyText.text = "";
      this.banner.isVisible = false;
      return;
    }

    // Score — T vs CT
    this.scoreText.text = `T  ${tScore}  :  ${ctScore}  CT   (R${roundNumber}/${maxRounds})`;

    // Phase + timer
    if (roundPhase === 1) {
      this.phaseText.text = "BUY TIME — Press B";
      this.timerText.text = `${buyTimer}s`;
      this.timerText.color = buyTimer <= 5 ? "#f66" : "#f0c040";
      this.moneyText.text = `$${money}`;
      this.banner.isVisible = true;
      this.bannerText.text  = `BUY TIME  ${buyTimer}s`;
    } else if (roundPhase === 2) {
      this.phaseText.text = "ROUND LIVE";
      const mins = Math.floor(roundTimer / 60);
      const secs = roundTimer % 60;
      this.timerText.text = `${mins}:${String(secs).padStart(2,"0")}`;
      this.timerText.color = roundTimer <= 30 ? "#f66" : "white";
      this.moneyText.text = `$${money}`;
      this.banner.isVisible = false;
    } else if (roundPhase === 3) {
      this.phaseText.text = "";
      this.timerText.text = "";
      this.moneyText.text = `$${money}`;
      this.banner.isVisible = true;
      const side = roundWinner === "T" ? "TERRORISTS WIN" : "CT WIN";
      const colour = roundWinner === "T" ? "#ff6060" : "#6060ff";
      this.bannerText.text  = side;
      this.bannerText.color = colour;
      this.banner.color = colour.replace("ff","44") + "80";
    } else if (roundPhase === 4) {
      this.banner.isVisible = true;
      const win = tScore > ctScore ? "TERRORISTS WIN THE MATCH!" : "CTs WIN THE MATCH!";
      this.bannerText.text = win;
    }
  }
}
