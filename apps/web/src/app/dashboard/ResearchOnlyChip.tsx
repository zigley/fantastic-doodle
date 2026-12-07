import { getHealth } from "@/lib/api";

type KillSwitches = {
  research_only: boolean;
  paper_trading_only: boolean;
  kill_switch_alerts: boolean;
  kill_switch_execution: boolean;
};

function FlagRow({ label, on }: { label: string; on: boolean }) {
  return (
    <li>
      {label}: {on ? "on" : "off"}
    </li>
  );
}

export default async function ResearchOnlyChip() {
  const health = await getHealth().catch(() => null);

  if (!health) {
    return (
      <div className="api-error-strip">
        <div className="container" style={{ paddingTop: 0, paddingBottom: 0 }}>
          Unable to connect to API server
        </div>
      </div>
    );
  }

  const switches: KillSwitches = health.kill_switches;
  const researchOnly =
    switches.research_only &&
    switches.paper_trading_only &&
    switches.kill_switch_execution;

  return (
    <div
      className="container"
      style={{
        display: "flex",
        justifyContent: "flex-end",
        paddingTop: 10,
        paddingBottom: 0,
      }}
    >
      <details className="research-only-chip">
        <summary>
          {researchOnly ? "Research-only" : "Safety flags"}
        </summary>
        <div className="research-only-popover">
          <strong>Kill switches &amp; research mode</strong>
          This desk is research-only: no live trading UI and no order
          execution from this surface. Flags below come from the health API.
          <ul>
            <FlagRow label="Research only" on={switches.research_only} />
            <FlagRow label="Paper trading only" on={switches.paper_trading_only} />
            <FlagRow label="Alerts disabled" on={switches.kill_switch_alerts} />
            <FlagRow
              label="Execution disabled"
              on={switches.kill_switch_execution}
            />
          </ul>
        </div>
      </details>
    </div>
  );
}
