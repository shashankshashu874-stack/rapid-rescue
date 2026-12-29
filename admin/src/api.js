// Send a fetch request and throw an error if the response is not OK.
async function request(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const reply = await res.json().catch(() => ({}));
    const reason = typeof reply.detail === "string" ? reply.detail : "Is the backend running?";
    throw new Error(`Not done: ${reason}`);
  }
  return res.json();
}

// Fetch the main admin state from the backend.
export function getAdmin() {
  return request("/api/admin");
}

// Fetch the route points for one trip ID.
export function getRoute(id) {
  return request(`/api/route/${encodeURIComponent(id)}`);
}

// Set the simulated traffic level (low, medium, or heavy).
export function setTraffic(level) {
  return request("/api/traffic", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level }),
  });
}

// Mark a trip as completed for an ambulance.
export function completeTrip(id, ambulance) {
  return request("/api/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ambulance }),
  });
}

// Send a manual signal command for a junction.
export function setManual(junction, action, side) {
  return request("/api/manual", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ junction, action, side }),
  });
}

// Start one of the 5 demo scenarios with test ambulances.
export function startScenario(number) {
  return request("/api/scenario", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ number }),
  });
}

// Stop the test ambulances of the scenario.
export function stopScenario() {
  return request("/api/scenario/stop", { method: "POST" });
}

// Fast forward: 1, 2 or 4 times the normal speed.
export function setSpeed(speed) {
  return request("/api/speed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ speed }),
  });
}
