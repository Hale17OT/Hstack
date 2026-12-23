import React, { useState } from "react";
import { RefreshCw } from "lucide-react";
import { usage } from "./summary.js";
import { ago, count, dateTime, duration } from "./format.js";
import { families, family } from "./models.js";
import { Legend, useAccountName, useNow } from "./ui.jsx";

const ranges = { 7: "Last 7 days", 30: "Last 30 days", 0: "All loaded runs" };
const keys = Object.keys(families);
const percent = (n, total) =>
  total ? Math.max(n ? 1 : 0, Math.round((100 * n) / total)) + "%" : "0%";
const dayLabel = (time) =>
  new Date(time).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

function Days({ days }) {
  const most = Math.max(1, ...days.map((d) => d.total));
  const every = Math.ceil(days.length / 7);
  const present = keys.filter((k) => days.some((d) => d.counts[k]));
  return (
    <figure className="days">
      <div className="days-scale" aria-hidden="true">
        <span>{most}</span>
        <span>0</span>
      </div>
      <div className="days-plot">
        {days.map((day, i) => {
          const parts = present.filter((k) => day.counts[k]);
          return (
            <div
              key={day.time}
              className="day"
              tabIndex={day.total ? 0 : undefined}
              role="img"
              aria-label={
                dayLabel(day.time) +
                ": " +
                (parts
                  .map((k) => `${families[k]} ${day.counts[k]}`)
                  .join(", ") || "no agents")
              }
            >
              <div
                className="day-bar"
                style={{ height: (100 * day.total) / most + "%" }}
              >
                {parts.map((k) => (
                  <i
                    key={k}
                    data-model={k}
                    style={{ flexGrow: day.counts[k] }}
                  />
                ))}
              </div>
              {(days.length - 1 - i) % every === 0 && (
                <span className="day-name" aria-hidden="true">
                  {dayLabel(day.time)}
                </span>
              )}
              {day.total > 0 && (
                <div
                  className="tooltip"
                  data-end={i > days.length / 2}
                  aria-hidden="true"
                >
                  <strong>{dayLabel(day.time)}</strong>
                  {parts.map((k) => (
                    <span key={k}>
                      <i className="swatch" data-model={k} />
                      {families[k]} <b>{day.counts[k]}</b>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </figure>
  );
}

function Capacity({ rows, checked, accounts, demo, busy, failed, refresh }) {
  const name = useAccountName();
  const now = useNow(false);
  const readings = new Map((rows ?? []).map((r) => [r.instanceId, r]));
  const configured = Object.entries(accounts).filter(([, a]) => a.codex);
  const ids = configured.length
    ? configured.map(([id]) => id)
    : [...readings.keys()];
  let note =
    "A check asks each enabled Codex account for its remaining allowance. It starts no agents.";
  if (failed)
    note =
      "The check did not finish. Confirm that the Codex CLI works, then try again.";
  else if (checked)
    note = checked.fresh
      ? "Checked " + ago(new Date(checked.time), now)
      : "Recorded when a workflow chose an account, " + dateTime(checked.time);

  function reading(id) {
    if (accounts[id] && !accounts[id].enabled)
      return <span className="quiet">Turned off in T3</span>;
    if (!rows) return <span className="quiet">Not checked yet</span>;
    const row = readings.get(id);
    // The probe omits an account that it could not read. The usual cause is
    // an expired sign-in, but the probe does not say.
    if (!row)
      return (
        <span className="bad">
          {checked?.fresh
            ? "No reading. It may need a new sign-in."
            : "No reading"}
        </span>
      );
    return [
      ["5 hours", row.fiveHourRemaining],
      ["Week", row.weeklyRemaining],
    ].map(([label, value]) => (
      <span className="meter" key={label}>
        <span className="quiet">{label}</span>
        {value == null ? (
          <span className="quiet">Not reported</span>
        ) : (
          <>
            <progress
              max="100"
              value={value}
              data-low={value < 15}
              aria-label={`${name(id)}, ${label}`}
            />
            <b>{value}%</b>
          </>
        )}
      </span>
    ));
  }
  return (
    <section aria-labelledby="capacity">
      <div className="section-head">
        <h2 id="capacity">Codex capacity left</h2>
        {!demo && (
          <button className="button" disabled={busy} onClick={refresh}>
            <RefreshCw size={15} />
            {busy ? "Checking accounts…" : "Check accounts now"}
          </button>
        )}
      </div>
      <p className="quiet" role="status">
        {note}
      </p>
      {ids.length > 0 && (
        <ul className="capacity">
          {ids.map((id) => (
            <li key={id}>
              <strong>{name(id)}</strong>
              {reading(id)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Table({ id, columns, children }) {
  return (
    <div
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-labelledby={id}
    >
      <table>
        <thead>
          <tr>
            {columns.map((name) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default function Models({
  runs,
  accounts,
  demo,
  hasMore,
  loading,
  loadOlder,
}) {
  const [range, setRange] = useState(30);
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(false);
  const name = useAccountName();
  const since = range ? now - range * 86400000 : 0;
  const data = usage(runs, { since, now });
  const oldest = Math.min(
    ...runs.map((r) => Date.parse(r.start)).filter(Number.isFinite),
  );
  const partial = hasMore && (!range || oldest > since);
  const recorded = runs
    .flatMap((r) => r.steps)
    .filter((s) => s.capacity?.length)
    .sort((a, b) => Date.parse(b.end ?? 0) - Date.parse(a.end ?? 0))[0];
  async function refresh() {
    setBusy(true);
    try {
      const res = await fetch("/usage", { headers: { "X-Studio": "usage" } });
      if (!res.ok) throw Error();
      setCheck({ rows: await res.json(), time: Date.now() });
    } catch {
      setCheck({ failed: true });
    } finally {
      setBusy(false);
    }
  }
  const reason = (row) => row.reason ?? (row.failed ? "Not recorded" : "");
  return (
    <section className="page models">
      <header className="page-head">
        <h1>Models and accounts</h1>
        <select
          aria-label="Period"
          value={range}
          onChange={(e) => setRange(Number(e.target.value))}
        >
          {[7, 30, 0].map((key) => (
            <option key={key} value={key}>
              {ranges[key]}
            </option>
          ))}
        </select>
      </header>
      {partial && (
        <p className="notice">
          Counts start on {dayLabel(oldest)}, the oldest loaded run.
          <button className="button" onClick={loadOlder} disabled={loading}>
            {loading ? "Loading…" : "Load older runs"}
          </button>
        </p>
      )}
      {!data.total ? (
        <p>No agents were delegated in this period.</p>
      ) : (
        <>
          <section aria-labelledby="daily">
            <div className="section-head">
              <h2 id="daily">{count(data.total, "agent")} delegated, by day</h2>
              <Legend
                keys={keys.filter((k) => data.days.some((d) => d.counts[k]))}
              />
            </div>
            <Days days={data.days} />
          </section>
          <section aria-labelledby="by-model">
            <h2 id="by-model">What each model did</h2>
            <Table
              id="by-model"
              columns={[
                "Model",
                "Agents",
                "Share",
                "Time worked",
                "Typical agent",
                "Failed or stopped",
                "Most common reason",
              ]}
            >
              {data.models.map((m) => (
                <tr key={m.id}>
                  <th scope="row">
                    <i className="swatch" data-model={family(m.model)} />
                    {m.id}
                  </th>
                  <td>{m.agents}</td>
                  <td>{percent(m.agents, data.total)}</td>
                  <td>{duration(m.work)}</td>
                  <td>{duration(m.median) ?? "Not recorded"}</td>
                  <td>
                    {m.failed
                      ? `${m.failed} (${percent(m.failed, m.agents)})`
                      : "None"}
                  </td>
                  <td>{reason(m)}</td>
                </tr>
              ))}
            </Table>
          </section>
          <section aria-labelledby="by-role">
            <h2 id="by-role">Who gets which work</h2>
            <p className="quiet">
              The kind of work is a guess from each delegation title.
            </p>
            <ul className="roles">
              {data.roles.map((row) => {
                const parts = keys.filter((k) => row.counts[k]);
                return (
                  <li key={row.role}>
                    <span>
                      {row.role} <span className="quiet">{row.total}</span>
                    </span>
                    <span
                      className="share"
                      role="img"
                      aria-label={parts
                        .map((k) => `${families[k]} ${row.counts[k]}`)
                        .join(", ")}
                    >
                      {parts.map((k) => (
                        <i
                          key={k}
                          data-model={k}
                          title={`${families[k]}: ${row.counts[k]} of ${row.total}`}
                          style={{ flexGrow: row.counts[k] }}
                        >
                          {row.counts[k] / row.total > 0.12 && (
                            <span>
                              {families[k]} {row.counts[k]}
                            </span>
                          )}
                        </i>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
      <Capacity
        rows={check?.rows ?? recorded?.capacity}
        checked={
          check?.rows
            ? { fresh: true, time: check.time }
            : recorded && { time: recorded.end }
        }
        failed={check?.failed}
        accounts={accounts}
        demo={demo}
        busy={busy}
        refresh={refresh}
      />
      {data.accounts.length > 0 && (
        <section aria-labelledby="by-account">
          <h2 id="by-account">Work by account</h2>
          <Table
            id="by-account"
            columns={[
              "Account",
              "Agents",
              "Time worked",
              "Failed or stopped",
              "Most common reason",
              "Last used",
            ]}
          >
            {data.accounts.map((a) => (
              <tr key={a.id}>
                <th scope="row">{name(a.id)}</th>
                <td>{a.agents}</td>
                <td>{duration(a.work)}</td>
                <td>{a.failed || "None"}</td>
                <td>{reason(a)}</td>
                <td>{ago(new Date(a.last), now)}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}
    </section>
  );
}
