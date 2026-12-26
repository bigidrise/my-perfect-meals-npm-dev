/**
 * Refuses PostgreSQL traffic from a test process unless that destination was
 * authorized after verification. It recognizes the PostgreSQL protocol itself,
 * so an unfamiliar hostname, proxy or driver does not get through.
 */
const net = require("node:net");
const { LOOPBACK, normalizeHost, applicationEndpoints, endpointKey } = require("./target.cjs");

const STATE = Symbol.for("mpm.databaseSocketGuard");
const DESTINATION = Symbol.for("mpm.databaseSocketDestination");
// SSLRequest, GSSENCRequest, CancelRequest, protocol 3.0 and 3.2.
const POSTGRES_OPENINGS = new Set([80877103, 80877104, 80877102, 196608, 196610]);
const DATABASE_PORTS = new Set([5432, 6543]);

function refusal(detail) {
  const error = new Error(`REFUSED database connection from a test process (${detail}). See docs/test-database-safety.md.`);
  error.code = "MPM_DATABASE_REFUSED";
  return error;
}

function destinationOf(args) {
  const list = Array.isArray(args[0]) ? args[0] : args;
  const first = list[0];
  if (first && typeof first === "object") {
    if (first.path) return { path: String(first.path) };
    return { host: normalizeHost(String(first.host || "localhost")), port: Number(first.port) };
  }
  if (typeof first === "string" && Number.isNaN(Number(first))) return { path: first };
  return { host: normalizeHost(typeof list[1] === "string" ? list[1] : "localhost"), port: Number(first) };
}

const keyOf = destination => destination.path ? `unix:${destination.path}` : endpointKey(destination);

function install() {
  if (net.Socket.prototype[STATE]) return net.Socket.prototype[STATE];
  const state = { allowed: new Set() };
  // Captured at install time, before anything can authorize itself.
  state.application = new Set(applicationEndpoints(process.env).endpoints);
  const applicationHosts = () => new Set([...state.application].map(key => key.slice(0, key.lastIndexOf(":"))).filter(host => host !== "loopback"));
  const { connect, write } = net.Socket.prototype;

  net.Socket.prototype.connect = function guardedConnect(...args) {
    const destination = destinationOf(args);
    this[DESTINATION] = destination;
    const key = keyOf(destination);
    if (!state.allowed.has(key)) {
      const sentinel = !destination.path && LOOPBACK.has(destination.host) && destination.port === 1;
      const application = !destination.path && (state.application.has(key) || applicationHosts().has(destination.host));
      const databasePort = DATABASE_PORTS.has(destination.port);
      if (sentinel || application || databasePort) {
        // Refused before the TCP connection is opened.
        this.destroy(refusal(application ? "application database" : "no verified test database"));
        return this;
      }
    }
    return connect.apply(this, args);
  };

  net.Socket.prototype.write = function guardedWrite(chunk, ...rest) {
    const destination = this[DESTINATION];
    if (destination && !this.__mpmOpeningChecked) {
      this.__mpmOpeningChecked = true;
      if (Buffer.isBuffer(chunk) && chunk.length >= 8 && POSTGRES_OPENINGS.has(chunk.readInt32BE(4)) &&
          !state.allowed.has(keyOf(destination))) {
        // Nothing has been sent: no login, no query.
        this.destroy(refusal("unverified PostgreSQL target"));
        return false;
      }
    }
    return write.call(this, chunk, ...rest);
  };

  state.authorize = destination => state.allowed.add(keyOf(destination));
  state.revoke = destination => state.allowed.delete(keyOf(destination));
  net.Socket.prototype[STATE] = state;
  return state;
}

const state = install();
module.exports = { authorize: state.authorize, revoke: state.revoke };
