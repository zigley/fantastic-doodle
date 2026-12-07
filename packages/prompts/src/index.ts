export {
  AGENT_PROMPT_VERSION,
  PROMPT_REGISTRY_VERSION,
  SHARED_RULES_VERSION,
} from "./version.js";
export { SHARED_OPERATING_RULES, withSharedRules } from "./shared-rules.js";
export {
  UNIVERSE_MANAGER_PROMPT,
  UNIVERSE_MANAGER_PROMPT_VERSION,
} from "./universe-manager.js";
export {
  SECTOR_SCOUT_PROMPT_VERSION,
  buildSectorScoutPrompt,
  buildSpecialSituationsScoutPrompt,
  type SectorScoutPromptInput,
} from "./sector-scout.js";
export {
  CATALYST_VERIFIER_PROMPT,
  CATALYST_VERIFIER_PROMPT_VERSION,
  buildCatalystVerifierPrompt,
  type CatalystVerifierPromptInput,
} from "./catalyst-verifier.js";
export {
  FUNDAMENTAL_PROMPT,
  FUNDAMENTAL_PROMPT_VERSION,
  buildFundamentalPrompt,
  type FundamentalPromptInput,
} from "./fundamental.js";
export {
  TECHNICAL_PROMPT,
  TECHNICAL_PROMPT_VERSION,
  buildTechnicalPrompt,
  type TechnicalPromptInput,
} from "./technical.js";
export {
  DOWNSIDE_RISK_PROMPT,
  DOWNSIDE_RISK_PROMPT_VERSION,
  buildDownsideRiskPrompt,
  type DownsideRiskPromptInput,
} from "./downside-risk.js";
export {
  OPTIONS_POSITIONING_PROMPT,
  OPTIONS_POSITIONING_PROMPT_VERSION,
} from "./options-positioning.js";
export { MACRO_REGIME_PROMPT, MACRO_REGIME_PROMPT_VERSION } from "./macro-regime.js";
export {
  OPENING_REACTION_PROMPT,
  OPENING_REACTION_PROMPT_VERSION,
} from "./opening-reaction.js";
export {
  PORTFOLIO_RISK_PROMPT,
  PORTFOLIO_RISK_PROMPT_VERSION,
} from "./portfolio-risk.js";
export {
  ORCHESTRATOR_PROMPT,
  ORCHESTRATOR_PROMPT_VERSION,
  buildOrchestratorPrompt,
  type OrchestratorPromptInput,
} from "./orchestrator.js";
export { POST_TRADE_PROMPT, POST_TRADE_PROMPT_VERSION } from "./post-trade.js";
export {
  DOCUMENT_EXTRACTOR_PROMPT,
  DOCUMENT_EXTRACTOR_PROMPT_VERSION,
  INGESTION_BOT_PROMPT,
  INGESTION_BOT_PROMPT_VERSION,
} from "./ingestion.js";

export const PACKAGE_NAME = "@mrd/prompts" as const;
