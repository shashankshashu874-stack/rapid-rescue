import { completeTrip } from "../api.js";
import Controls, { JunctionBox } from "./Controls.jsx";

// On this computer the driver page has its own port. Online it is the main address
const DRIVER_PAGE =
  window.location.port === "3001" ? `http://${window.location.hostname}:3000/` : "/";

// Format an ISO timestamp string as HH:MM:SS.
function formatEventTime(timeStr) {
  if (!timeStr) {
    return "";
  }
  const match = /T(\d{2}:\d{2}:\d{2})/.exec(String(timeStr));
  if (match) {
    return match[1];
  }
  return String(timeStr);
}

// Turn the details of an event into short text instead of JSON.
function shortDetails(event) {
  const details = String(event.details || "");
  const start = details.indexOf("{");
  if (start === -1) {
    return details;
  }
  try {
    const data = JSON.parse(details.slice(start));
    const words = [details.slice(0, start).trim(), data.ambulance, data.risk, data.action];
    return words.filter(Boolean).join(" ");
  } catch {
    return details.slice(0, start).trim();
  }
}

// Build the priority summary line for a junction decision.
function formatDecision(name, decision) {
  const base = `${name}: ${decision.first} first, ${decision.reason}`;
  if (decision.next && decision.next.length > 0) {
    return `${base}. Next: ${decision.next.join(", ")}`;
  }
  return base;
}

// Render the junction table or map status message inside a trip card.
function TripJunctions({ trip }) {
  if (trip.map_status === "loading") {
    return <div className="trip-status-msg">Reading the map...</div>;
  }
  if (trip.map_status === "failed") {
    return (
      <div className="trip-status-msg">Map server is busy, trying again</div>
    );
  }
  const list = trip.junctions || [];
  if (trip.map_status === "ready" && list.length === 0) {
    return (
      <div className="trip-status-msg">No main junction on this route</div>
    );
  }
  if (list.length === 0) {
    return null;
  }

  return (
    <table className="junction-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Distance</th>
          <th>Arrival</th>
          <th>Vehicles</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {list.map((item) => (
          <tr key={`${item.junction}-${item.from}`}>
            <td>{item.junction}</td>
            <td>{Math.round(item.distance)} m</td>
            <td>
              {item.eta !== null && item.eta !== undefined
                ? `${Math.round(item.eta)} s`
                : "-"}
            </td>
            <td>{item.vehicles === undefined ? "-" : `${item.vehicles} ${item.traffic}`}</td>
            <td>{item.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// End a trip by hand, for example if the driver forgot it.
async function closeTrip(trip) {
  if (!window.confirm(`Close the trip of ${trip.ambulance}? Its signals go back to normal.`)) {
    return;
  }
  try {
    await completeTrip(trip.id, trip.ambulance);
  } catch (problem) {
    window.alert(problem.message);
  }
}

// Side panel showing trip cards, junction priority decisions, and the event log.
export default function SidePanel({
  data,
  offline,
  selectedJunction,
  onCloseJunction,
  trips,
  junctions,
  events,
  followedTripId,
  onSelectTrip,
}) {
  const decisions = Object.entries(junctions || {}).filter(
    ([, jData]) => jData && jData.decision
  );

  const sortedEvents = [...(events || [])]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const timeA = String(a.item.time || "");
      const timeB = String(b.item.time || "");
      if (timeA !== timeB) {
        return timeB.localeCompare(timeA);
      }
      return b.idx - a.idx;
    })
    .map((entry) => entry.item);

  return (
    <aside className="side-panel">
      <Controls data={data} offline={offline} />
      {junctions[selectedJunction] && (
        <JunctionBox
          key={selectedJunction}
          name={selectedJunction}
          junction={junctions[selectedJunction]}
          onClose={onCloseJunction}
        />
      )}
      <div className="panel-section">
        {trips.length === 0 ? (
          <p className="empty-text">No active ambulance</p>
        ) : (
          trips.map((trip) => {
            const metresLeft = Math.max(
              0,
              Math.round(trip.total - trip.progress)
            );
            const isFollowed = trip.id === followedTripId;
            return (
              <div
                key={trip.id}
                className={`trip-card${isFollowed ? " followed" : ""}`}
                onClick={() => onSelectTrip(trip.id)}
              >
                <div className="trip-header">
                  <strong>{trip.ambulance}</strong>
                  <span className={`risk-badge risk-${trip.risk}`}>
                    {trip.risk}
                  </span>
                </div>
                <div className="trip-row">Driver: {trip.driver}</div>
                <div className="trip-row">Metres left: {metresLeft} m</div>
                <TripJunctions trip={trip} />
                <button
                  type="button"
                  className="panel-btn close-trip"
                  onClick={(click) => {
                    click.stopPropagation(); // do not also select this trip
                    closeTrip(trip);
                  }}
                >
                  Close trip
                </button>
                <a
                  className="panel-btn driver-link"
                  href={`${DRIVER_PAGE}?ambulance=${encodeURIComponent(trip.ambulance)}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(click) => click.stopPropagation()}
                >
                  Driver page
                </a>
              </div>
            );
          })
        )}
      </div>

      {decisions.length > 0 && (
        <div className="panel-box">
          <h2 className="panel-heading">Priority</h2>
          {decisions.map(([name, jData]) => (
            <div key={name} className="priority-item">
              {formatDecision(name, jData.decision)}
            </div>
          ))}
        </div>
      )}

      <div className="panel-box event-log-box">
        <h2 className="panel-heading">Event log</h2>
        {sortedEvents.length === 0 ? (
          <p className="empty-text">No events yet</p>
        ) : (
          <ul className="event-list">
            {sortedEvents.map((ev, index) => (
              <li
                key={`${ev.time}-${ev.id || ""}-${ev.event}-${index}`}
                className="event-item"
              >
                <span className="event-time">{formatEventTime(ev.time)}</span>
                <span className="event-text">
                  <strong>{ev.event}</strong>
                  {shortDetails(ev) ? `: ${shortDetails(ev)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
