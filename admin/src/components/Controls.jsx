import { useEffect, useRef, useState } from "react";
import { setManual, setSpeed, setTraffic, startScenario, stopScenario } from "../api.js";

const LEVELS = ["low", "medium", "heavy"];

// The 5 demo scenarios. Each result is ticked when it is really seen in the data.
const SCENARIOS = {
  1: {
    name: "Green corridor",
    results: ["Signal accepted the command", "Other roads: yellow, then all red", "Ambulance passed a signal"],
  },
  2: {
    name: "Heavy traffic",
    results: ["Traffic is heavy", "Green is given earlier (over 350 m)", "Ambulance passed a signal"],
  },
  3: {
    name: "Two ambulances",
    results: ["Two ambulances are driving", "One of them waits at a junction", "The green went to the other one"],
  },
  4: {
    name: "Stable patient",
    results: ["Risk is moderate", "Signal accepted the command", "Ambulance passed a signal"],
  },
  5: {
    name: "Connection lost",
    note: "Just watch. The connection is cut by itself when the first signal accepts the green. It comes back after about 15 seconds.",
    results: ["Fail-safe is ON", "Connection is back", "Ambulance passed a signal after that"],
  },
};

// Check the 3 results of a scenario. "before" is the data of one second ago.
function checkResults(number, data, before, seen) {
  const items = data.trips.flatMap((trip) => trip.junctions || []);
  const places = Object.values(data.junctions);
  const accepted = items.some((item) => item.status === "accepted");
  const passed = items.filter((item) => item.status === "passed").length;
  const passedBefore = before.trips
    .flatMap((trip) => trip.junctions || [])
    .filter((item) => item.status === "passed").length;
  const justPassed = passed > passedBefore;
  const changing = places.some(
    (place) => place.decision && ["yellow", "all red"].includes(place.stage)
  );
  if (number === "1") {
    return [accepted, changing, justPassed];
  }
  if (number === "2") {
    const early = items.some((item) => item.command_metres > 350);
    return [data.traffic === "heavy", early, justPassed];
  }
  if (number === "3") {
    const waits = places.some((place) => place.decision?.next?.length > 0);
    const changed = Object.entries(data.holders).some(
      ([name, id]) => before.holders[name] && before.holders[name] !== id
    );
    return [data.trips.length >= 2, waits, changed];
  }
  if (number === "4") {
    return [data.trips.some((trip) => trip.risk === "moderate"), accepted, justPassed];
  }
  const back = seen[0] && data.fail_safe === null;
  return [data.fail_safe !== null, back, seen[1] && justPassed];
}

// Run a request and show the reason for 5 seconds if it fails.
function useRequest() {
  const [error, setError] = useState("");
  useEffect(() => {
    if (!error) {
      return undefined;
    }
    const timer = setTimeout(() => setError(""), 5000);
    return () => clearTimeout(timer);
  }, [error]);
  async function run(request) {
    setError("");
    try {
      await request;
    } catch (problem) {
      setError(problem.message);
    }
  }
  return [error, run];
}

// The 5 scenario buttons, the steps and the ticks.
function ScenarioBox({ data }) {
  const [shown, setShown] = useState(null);
  const [seen, setSeen] = useState([false, false, false]);
  const [error, run] = useRequest();
  const beforeRef = useRef(null);
  const startedRef = useRef(null);
  const running = data?.scenario ?? null;

  useEffect(() => {
    if (!data) {
      return;
    }
    const before = beforeRef.current;
    beforeRef.current = data;
    if (running && startedRef.current !== running) {
      startedRef.current = running; // a new start: remove the old ticks
      setShown(running);
      setSeen([false, false, false]);
      return;
    }
    if (!running) {
      startedRef.current = null;
      return;
    }
    if (before) {
      setSeen((old) => {
        const now = checkResults(running, data, before, old);
        return old.map((tick, i) => tick || Boolean(now[i]));
      });
    }
  }, [data, running]);

  const scenario = SCENARIOS[shown];
  return (
    <div className="panel-box">
      <h2 className="panel-heading">Demo scenario</h2>
      <div className="button-row">
        {Object.entries(SCENARIOS).map(([number, item]) => (
          <button
            type="button"
            key={number}
            className={`panel-btn${running === number ? " selected" : ""}`}
            disabled={!data || running !== null || data.trips.length > 0}
            onClick={() => run(startScenario(number))}
          >
            {number}. {item.name}
          </button>
        ))}
        {running && (
          <button type="button" className="panel-btn danger" onClick={() => run(stopScenario())}>
            Stop
          </button>
        )}
      </div>
      {error && <div className="request-error">{error}</div>}
      {scenario && (
        <div className="scenario-steps">
          <strong>
            {shown}. {scenario.name}
            {running ? "" : " (finished)"}
          </strong>
          {scenario.note && <p className="scenario-note">{scenario.note}</p>}
          {scenario.results.map((text, i) => (
            <div key={text} className={`scenario-result${seen[i] ? " seen" : ""}`}>
              {seen[i] ? "\u2713" : "\u25CB"} {text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Fast forward: signals, cars and simulated ambulances run faster on both pages.
function SpeedBox({ speed, disabled }) {
  const [error, run] = useRequest();
  return (
    <div className="panel-box">
      <h2 className="panel-heading">Fast forward</h2>
      <div className="button-row">
        {[1, 2, 4].map((value) => (
          <button
            type="button"
            key={value}
            className={`panel-btn${speed === value ? " selected" : ""}`}
            disabled={disabled}
            onClick={() => run(setSpeed(value))}
          >
            {value === 1 ? "Normal 1x" : `${"\u25B6".repeat(value / 2 + 1)} ${value}x`}
          </button>
        ))}
      </div>
      {error && <div className="request-error">{error}</div>}
    </div>
  );
}

// Low, medium or heavy traffic for all roads.
function TrafficBox({ level, disabled }) {
  const [error, run] = useRequest();
  return (
    <div className="panel-box">
      <h2 className="panel-heading">Traffic</h2>
      <div className="button-row">
        {LEVELS.map((name) => (
          <button
            type="button"
            key={name}
            className={`panel-btn traffic-${name}${level === name ? " selected" : ""}`}
            disabled={disabled}
            onClick={() => run(setTraffic(name))}
          >
            <span className="traffic-colour" /> {name}
          </button>
        ))}
      </div>
      {error && <div className="request-error">{error}</div>}
    </div>
  );
}

// Every road of the clicked junction, and the manual control.
export function JunctionBox({ name, junction, onClose }) {
  const [error, run] = useRequest();

  // Ask first, because this changes a real signal.
  function order(action, side, question) {
    if (window.confirm(question)) {
      run(setManual(name, action, side));
    }
  }

  return (
    <div className="panel-box junction-box">
      <div className="junction-box-head">
        <h2 className="panel-heading">Junction {name}</h2>
        <button type="button" className="panel-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <table className="junction-table">
        <thead>
          <tr>
            <th>Road</th>
            <th>Light</th>
            <th>Vehicles</th>
            <th>Manual</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(junction.roads).map(([side, road]) => (
            <tr key={side}>
              <td>{side}</td>
              <td className={`light-text light-${road.light || "off"}`}>
                {road.light || "no signal"}
              </td>
              <td>
                {road.vehicles} {road.traffic}
              </td>
              <td>
                <button
                  type="button"
                  className="panel-btn"
                  onClick={() => order("green", side, `Give green to the ${side} road of ${name}?`)}
                >
                  Give green
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="button-row">
        <button
          type="button"
          className="panel-btn"
          onClick={() => order("normal", undefined, `Use the normal cycle at ${name}, also for ambulances?`)}
        >
          Normal cycle
        </button>
        <button type="button" className="panel-btn" onClick={() => run(setManual(name, "automatic"))}>
          Automatic
        </button>
      </div>
      {junction.manual && (
        <div className="manual-text">MANUAL: {junction.manual}. Automatic again after 2 minutes.</div>
      )}
      {error && <div className="request-error">{error}</div>}
    </div>
  );
}

// The control part of the side panel.
export default function Controls({ data, offline }) {
  return (
    <>
      <ScenarioBox data={offline ? null : data} />
      <SpeedBox
        speed={data?.speed_up}
        disabled={!data || offline || data.trips.length === 0}
      />
      <TrafficBox level={data?.traffic} disabled={!data || offline} />
    </>
  );
}
