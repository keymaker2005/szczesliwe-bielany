// js/gang/drive.js
// Driving with a slide. The car's velocity is a vector of its own: turning the body does not turn it, the tyres'
// grip pulls it round. The handbrake (and a hard turn at speed) lets the grip go, so the tail comes out.
// A body is { position, heading, speed (along the heading), vx, vz (the rest: slip and knocks), steerAngle, yawRate,
// angularVel (spin from a knock) }, the same fields as the player's car in js/controllers.js, so the collisions of
// controllers.js and traffic.js work on it unchanged. Pure arithmetic: patrols drive with it too.

const TUNE = {
  top: 31, reverse: 9, power: 9.5, brake: 17, coast: 1.1, hold: 3.6, drag: 0.0042,
  steer: 0.52, yaw: 1.75, grip: 7.5, slideGrip: 2.6, handGrip: 1.15, slideAt: 5.5,
};

function drive(c, input, dt, tune = TUNE) {
  // throttle -1..1, steer -1 (right) .. 1 (left), limit: the speed (m/s) the driver keeps to, above it the engine holds back
  const { throttle = 0, steer = 0, hand = false, limit = tune.top } = input;
  let sin = Math.sin(c.heading), cos = Math.cos(c.heading);
  // the velocity in the world, then along and across the body
  let wx = sin * c.speed + (c.vx || 0), wz = cos * c.speed + (c.vz || 0);

  c.steerAngle += (steer * tune.steer - c.steerAngle) * Math.min(1, dt * 9);
  const along0 = wx * sin + wz * cos;
  const v = Math.abs(along0);
  const reach = Math.min(1, v / 7) * (1 - 0.5 * Math.min(1, v / 36)) * (hand ? 1.45 : 1);
  const want = (c.steerAngle / tune.steer) * tune.yaw * reach * (along0 < -0.3 ? -1 : 1);
  c.yawRate = (c.yawRate || 0) + (want - (c.yawRate || 0)) * Math.min(1, dt * (hand ? 6 : 9));
  c.heading += (c.yawRate + (c.angularVel || 0)) * dt;
  c.angularVel = (c.angularVel || 0) * Math.exp(-dt * 5);

  sin = Math.sin(c.heading); cos = Math.cos(c.heading);
  let along = wx * sin + wz * cos;
  let ax = wx - sin * along, az = wz - cos * along; // across
  const slip = Math.hypot(ax, az);

  // engine and brakes
  if (hand) along -= Math.sign(along) * Math.min(Math.abs(along), 6.5 * dt);
  else if (throttle && along * throttle < -0.2) along -= Math.sign(along) * Math.min(Math.abs(along), Math.abs(throttle) * tune.brake * dt);
  else if (throttle > 0 && along > limit) along = Math.max(limit, along - tune.hold * dt);
  else if (throttle > 0) along = Math.max(along, Math.min(limit, tune.top, along + throttle * tune.power * (1 - 0.62 * Math.max(0, along) / tune.top) * dt));
  else if (throttle < 0) along = Math.min(along, Math.max(-tune.reverse, along + throttle * tune.power * 0.7 * dt));
  else along -= Math.sign(along) * Math.min(Math.abs(along), tune.coast * dt);
  along /= 1 + tune.drag * Math.abs(along) * dt;

  const grip = hand ? tune.handGrip : slip > tune.slideAt ? tune.slideGrip : tune.grip;
  const keep = Math.exp(-grip * dt);
  // part of the speed lost across comes back along the body: a slide does not stop the car dead
  const gained = slip * (1 - keep) * (hand ? 0.1 : 0.42);
  if (along > 2 && throttle > 0) along = Math.min(tune.top, along + gained);
  ax *= keep; az *= keep;
  c.speed = along;
  c.vx = ax; c.vz = az;
  c.slip = Math.hypot(ax, az);
  c.position.x += (sin * along + ax) * dt;
  c.position.z += (cos * along + az) * dt;
  return c;
}

export { TUNE, drive };
