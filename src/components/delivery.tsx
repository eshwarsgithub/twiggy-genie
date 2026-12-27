"use client";

import { memo, useEffect, useState } from "react";
import { sceneAt, TIMELINE, type OrderStatus, type Scene } from "@/core/lifecycle";
import type { Order } from "./api";
import css from "./delivery.module.css";

/* The city is a grid seen from above at an angle. Everything is drawn from grid positions, so nothing has to be placed by hand. */
const CELL = 54;
type Point = readonly [number, number];
const at = (x: number, y: number, z = 0): Point => [(x - y) * CELL, (x + y) * CELL / 2 - z];
const shape = (...points: Point[]) => points.map((p) => p.map((n) => n.toFixed(1)).join()).join(" ");

const isRoad = (x: number, y: number) => (((x - 2) % 3) + 3) % 3 === 0 || (((y - 1) % 3) + 3) % 3 === 0;
const SHOP: Point = [3, 2];
const HOME: Point = [9, 2];
const TO_SHOP: Point[] = [[-1.5, 1.5], [2.5, 1.5], [2.5, 2.8]];
const TO_HOME: Point[][] = [
  [[2.5, 2.8], [2.5, 4.5], [5.5, 4.5], [5.5, 1.5], [8.5, 1.5], [8.5, 2.8]],
  [[2.5, 2.8], [2.5, 1.5], [5.5, 1.5], [5.5, 4.5], [8.5, 4.5], [8.5, 2.8]],
];
const WALLS = [["#ffb25c", "#e88b35", "#ffd08f"], ["#f4705b", "#cf4a37", "#ff9583"], ["#7cc6b8", "#4f9f91", "#a5e0d4"], ["#fff3dc", "#e2cfa8", "#fffaf0"], ["#8f9fe0", "#6677c0", "#b3c0f5"]] as const;
const seedOf = (id: string) => [...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7);
const noise = (x: number, y: number, seed: number) => Math.abs(Math.sin(x * 127.1 + y * 311.7 + seed) * 43758.5453) % 1;

function Block({ x, y, height, colours, inset = 0.1 }: { x: number; y: number; height: number; colours: readonly [string, string, string]; inset?: number }) {
  const [a, b, c, d] = [x + inset, x + 1 - inset, y + inset, y + 1 - inset];
  const floors = Math.floor((height - 8) / 15);
  return (
    <g>
      <polygon points={shape(at(a, d), at(b, d), at(b + 0.35, d - 0.1), at(b + 0.35, c), at(b, c))} fill="#3b1d10" opacity=".13" />
      <polygon points={shape(at(a, d), at(b, d), at(b, d, height), at(a, d, height))} fill={colours[0]} />
      <polygon points={shape(at(b, c), at(b, d), at(b, d, height), at(b, c, height))} fill={colours[1]} />
      <polygon points={shape(at(a, c, height), at(b, c, height), at(b, d, height), at(a, d, height))} fill={colours[2]} />
      {Array.from({ length: Math.max(floors, 0) }, (_, f) => [0.2, 0.6].map((w) => {
        const [low, high] = [7 + f * 15, 15 + f * 15];
        const [p, q] = [a + w * (b - a), a + (w + 0.22) * (b - a)];
        const [r, s] = [c + w * (d - c), c + (w + 0.22) * (d - c)];
        return <g key={`${f}${w}`}>
          <polygon points={shape(at(p, d, low), at(q, d, low), at(q, d, high), at(p, d, high))} fill="#fffbe6" opacity=".85" />
          <polygon points={shape(at(b, r, low), at(b, s, low), at(b, s, high), at(b, r, high))} fill="#fffbe6" opacity=".5" />
        </g>;
      }))}
    </g>
  );
}

function Tree({ x, y, size }: { x: number; y: number; size: number }) {
  const [cx, cy] = at(x, y);
  return (
    <g transform={`translate(${cx} ${cy}) scale(${size})`}>
      <ellipse cx="5" cy="1" rx="13" ry="5" fill="#3b1d10" opacity=".14" /><path d="M0 0v-12" stroke="#8a5a34" strokeWidth="4" />
      <circle cy="-20" r="12" fill="#3f9b5f" /><circle cx="-4" cy="-24" r="7" fill="#62bd7e" />
    </g>
  );
}

/** Never changes for an order, so it is drawn once. */
const City = memo(function City({ seed }: { seed: number }) {
  const cells: Point[] = [];
  for (let sum = -10; sum <= 30; sum += 1) for (let x = -8; x <= 18; x += 1) {
    const y = sum - x;
    if (y >= -8 && y <= 13 && x - y > -13 && x - y < 20) cells.push([x, y]);
  }
  return (
    <>
      {cells.filter(([x, y]) => !isRoad(x, y)).map(([x, y]) => (
        <polygon key={`${x},${y}`} points={shape(at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1))} fill={noise(x, y, seed) < 0.3 ? "#bfe3b0" : "#f6e3bd"} stroke="#fff8e8" strokeWidth="3" />
      ))}
      {[-7, -4, -1, 2, 5, 8, 11, 14, 17].map((x) => <path key={x} d={`M${at(x + 0.5, -8).join()}L${at(x + 0.5, 14).join()}`} className={css.lines} />)}
      {[-8, -5, -2, 1, 4, 7, 10, 13].map((y) => <path key={y} d={`M${at(-8, y + 0.5).join()}L${at(19, y + 0.5).join()}`} className={css.lines} />)}
    </>
  );
});

const Buildings = memo(function Buildings({ seed }: { seed: number }) {
  const parts = [];
  for (let sum = -10; sum <= 30; sum += 1) for (let x = -8; x <= 18; x += 1) {
    const y = sum - x;
    if (y < -8 || y > 13 || x - y <= -13 || x - y >= 20 || isRoad(x, y)) continue;
    const n = noise(x, y, seed);
    if (x === SHOP[0] && y === SHOP[1]) parts.push(<Block key="shop" x={x} y={y} height={30} colours={["#c22316", "#96170d", "#e8412f"]} inset={0.06} />);
    else if (x === HOME[0] && y === HOME[1]) parts.push(<Block key="home" x={x} y={y} height={30} colours={["#17613a", "#0f4629", "#2a8a57"]} inset={0.06} />);
    else if (n < 0.3) parts.push(<g key={`${x},${y}`}><Tree x={x + 0.3} y={y + 0.35} size={0.8} /><Tree x={x + 0.7} y={y + 0.6} size={1} /></g>);
    // Streets the rider uses must stay visible, so buildings in front of them are low.
    else parts.push(<Block key={`${x},${y}`} x={x} y={y} height={y < 1 ? 34 + n * 74 : 13 + n * 20} colours={WALLS[Math.floor(n * 97) % WALLS.length]!} />);
  }
  return <>{parts}</>;
});

/** Where the rider is on a route, and which way they face. */
function along(route: Point[], progress: number) {
  const legs = route.slice(1).map((to, i) => ({ from: route[i]!, to, length: Math.abs(to[0] - route[i]![0]) + Math.abs(to[1] - route[i]![1]) }));
  let left = progress * legs.reduce((sum, l) => sum + l.length, 0);
  let index = 0;
  while (index < legs.length - 1 && left > legs[index]!.length) left -= legs[index++]!.length;
  const { from, to, length } = legs[index]!;
  const part = Math.min(left / length, 1);
  const spot: Point = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
  const face = to[0] > from[0] ? "skewY(26.57)" : to[1] < from[1] ? "skewY(-26.57)" : "scale(-1 1) skewY(26.57)";
  return { spot, face, mirrored: to[1] > from[1], done: [...route.slice(0, index + 1), spot] };
}

function Scooter({ mirrored = false }: { mirrored?: boolean }) {
  return (
    <g>
      <ellipse cx="4" cy="16" rx="76" ry="6" fill="#2a1208" opacity=".22" />
      <g className={css.bounce}>
        <path d="M-56 -12c0 -24 12 -36 32 -36h28c9 0 11 6 12 14l2 16h17l13 -44c2 -7 6 -9 12 -9l3 10l-5 2l8 34c12 3 19 12 20 25h-15a21 21 0 0 0 -40 0h-54a21 21 0 0 0 -39 0z" fill="#e23524" />
        <path d="M-50 -22c3 -14 12 -20 26 -20h26c6 0 8 4 9 8z" fill="#ff6a57" /><path d="M52 -36l10 8" stroke="#fff3c4" strokeWidth="7" strokeLinecap="round" />
        <path d="M-30 -54h40a5 5 0 0 1 0 10h-40a5 5 0 0 1 0 -10z" fill="#2a1208" />
        <path d="M-4 -52c14 -4 24 0 26 8l2 26" fill="none" stroke="#23407a" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" /><path d="M18 -14h18" stroke="#2a1208" strokeWidth="9" strokeLinecap="round" />
        <path d="M-20 -54c-4 -26 2 -48 18 -50c14 0 19 14 16 50z" fill="#ffc22e" /><path d="M-20 -66h34" stroke="#fff" strokeWidth="5" opacity=".8" />
        <path d="M2 -92l20 24l24 -5" fill="none" stroke="#f0a90c" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" /><circle cx="47" cy="-73" r="6" fill="#c98757" />
        <path d="M-2 -106h12v10h-12z" fill="#b87748" /><circle cx="6" cy="-120" r="16" fill="#c98757" />
        <path d="M-13 -118c-2 -24 34 -28 38 -5l-1 5h-14l-4 8h-14z" fill="#e23524" /><path d="M10 -122h16l-2 11h-12z" fill="#223" opacity=".75" /><path d="M-6 -131q8 -8 18 -5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".7" />
        <rect x="-104" y="-104" width="76" height="60" rx="8" fill="#1d4e89" /><rect x="-104" y="-104" width="76" height="13" rx="6" fill="#2f6bb5" />
        {/* The words must not be back to front when the scooter faces left. */}
        <g transform={`translate(-66 -68)${mirrored ? " scale(-1 1)" : ""}`} textAnchor="middle"><text className={css.ad}>AccioJob</text><text y="13" className={css.adSmall}>India AI Open</text></g>
      </g>
      {[-37, 54].map((x) => <g key={x} transform={`translate(${x} 0)`}><g className={css.wheel}>
        <circle r="15" fill="#22181a" /><circle r="8" fill="#d8dce4" /><path d="M-8 0h16M0 -8v16" stroke="#7a808c" strokeWidth="2.5" /></g></g>)}
    </g>
  );
}

function Pin({ spot, colour, children }: { spot: Point; colour: string; children: React.ReactNode }) {
  const [x, y] = at(spot[0] + 0.5, spot[1] + 0.5, 34);
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse className={css.pulse} rx="26" ry="13" fill={colour} />
      <g className={css.pin}><path d="M0 0c-6 -14 -23 -22 -23 -41a23 23 0 0 1 46 0c0 19 -17 27 -23 41z" fill={colour} stroke="#fff" strokeWidth="4" />
        <g transform="translate(0 -41)" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">{children}</g></g>
    </g>
  );
}

function CityMap({ orderId, scene }: { orderId: string; scene: Scene }) {
  const seed = seedOf(orderId);
  const toHome = TO_HOME[seed % TO_HOME.length]!;
  const toShop = scene.step === "to_restaurant";
  const { spot, face, mirrored, done } = along(toShop ? TO_SHOP : toHome, scene.progress);
  const [x, y] = at(...spot);
  // The camera goes most of the way with the rider.
  const camera = { transform: `translate(${-(110 + (x - 110) * 0.7)}px, ${-(150 + (y - 150) * 0.7)}px)` };
  const line = (points: Point[]) => shape(...points.map((p) => at(...p)));
  return (
    <svg viewBox="-460 -230 920 460" preserveAspectRatio="xMidYMid slice" className={css.scene} role="img" aria-label="Drawn map with the rider, the restaurant and your door">
      <rect x="-1200" y="-800" width="2400" height="1600" fill="#fffdf6" />
      <g className={css.camera} style={camera}>
        <City seed={seed} />
        <polyline points={line(toHome)} className={css.route} opacity=".3" />
        {toShop && <polyline points={line(TO_SHOP)} className={css.route} opacity=".3" />}
        <polyline points={line(done)} className={css.route} />
        <Buildings seed={seed} />
        <polyline points={line(toShop ? TO_SHOP : toHome)} className={css.ants} />
        <Pin spot={SHOP} colour="#c22316"><path d="M-6 -10v7q3 4 6 0v-7M-3 -2v13M7 -10q-5 7 0 11v10" /></Pin>
        <Pin spot={HOME} colour="#17613a"><path d="M-11 0l11 -10l11 10M-7 -2v11h14v-11" /></Pin>
        <g className={css.camera} style={{ transform: `translate(${x}px, ${y}px)` }}>
          <g className={scene.step === "collecting" || scene.step === "arrived" ? css.still : css.moving} transform={`${face} scale(.5)`}><Scooter mirrored={mirrored} /></g>
        </g>
      </g>
    </svg>
  );
}

const LEAVES = ["#e23524", "#3f9b5f", "#ffc22e", "#f0730c", "#3f9b5f"];

/** A genie lamp, held up in the chef's free hand. */
const Lamp = () => (
  <g transform="translate(271 178) scale(1.5)">
    <circle cx="32" cy="34" r="46" fill="url(#glow)" className={css.flicker} />
    <g fill="#ffc22e"><path d="M4 28c9-1 12 5 19 5h23c1 10-5 17-14 17-11 0-15-6-18-13-2-4-5-6-10-6z" /><path d="M23 57c1-6 5-8 9.500-8s8.500 2 9.500 8z" /><path d="M24 30c1-7 5-10 10-10s9 3 10 10z" /><circle cx="34" cy="17" r="4" /></g>
    <path d="M45 35c14-7 17 9-2 10" fill="none" stroke="#ffc22e" strokeWidth="5" strokeLinecap="round" />
    <path d="M22 45c6 4 14 4 20 -3c-2 5 -6 8 -11 8c-4 0 -7 -2 -9 -5z" fill="#e39a0c" /><path d="M29 26q2 -3 5 -3" fill="none" stroke="#fff6d6" strokeWidth="2" strokeLinecap="round" />
    <path className={css.twinkle} d="M4 2c1 7 3 9 10 10-7 1-9 3-10 10-1-7-3-9-10-10 7-1 9-3 10-10z" fill="#fff" />
  </g>
);

function Kitchen({ step, dish }: { step: Scene["step"]; dish: string }) {
  const cooking = step === "cooking";
  return (
    <svg viewBox="0 0 920 460" preserveAspectRatio="xMidYMid slice" className={`${css.scene} ${css.kitchen}`} aria-hidden="true">
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#5b1f2e" /><stop offset="1" stopColor="#a3402c" /></linearGradient>
        <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#33306b" /><stop offset=".6" stopColor="#d8617a" /><stop offset="1" stopColor="#ffc46b" /></linearGradient>
        <radialGradient id="glow"><stop stopColor="#ffd77a" stopOpacity=".75" /><stop offset="1" stopColor="#ffd77a" stopOpacity="0" /></radialGradient>
        <linearGradient id="fire" x1="0" y1="1" x2="0" y2="0"><stop stopColor="#3aa0ff" /><stop offset=".35" stopColor="#ff9d1f" /><stop offset="1" stopColor="#ffe36b" /></linearGradient>
        <linearGradient id="coat" x1="0" x2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#e6dcd6" /></linearGradient>
        <pattern id="tiles" width="54" height="30" patternUnits="userSpaceOnUse"><path d="M0 0h54M0 15h54M13 0v15M40 15v15" stroke="#fff" strokeOpacity=".09" strokeWidth="2" /></pattern>
        <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" /></filter>
      </defs>
      <rect width="920" height="460" fill="url(#wall)" /><rect y="120" width="920" height="220" fill="url(#tiles)" />
      <g transform="translate(90 70)"><rect width="190" height="170" rx="12" fill="url(#dusk)" /><path d="M0 170v-46h24v-30h30v50h22v-64h34v44h26v-28h28v40h26v34z" fill="#241a4a" opacity=".85" />
        <path d="M60 110h6M84 96h6M94 116h6M126 128h6M150 116h6M34 112h6" stroke="#ffe08a" strokeWidth="6" /><rect width="190" height="170" rx="12" fill="none" stroke="#3a1420" strokeWidth="10" /><path d="M95 0v170M0 85h190" stroke="#3a1420" strokeWidth="6" /></g>
      <g transform="translate(640 96)"><rect y="62" width="220" height="11" rx="4" fill="#3a1420" /><rect y="150" width="220" height="11" rx="4" fill="#3a1420" />
        {[["#ffc22e", 8, 44], ["#3f9b5f", 50, 54], ["#f4705b", 92, 38], ["#fff3dc", 132, 50], ["#7cc6b8", 174, 42]].map(([c, x, h]) => <g key={x}><rect x={Number(x)} y={62 - Number(h)} width="32" height={Number(h)} rx="6" fill={String(c)} /><rect x={Number(x) + 3} y={58 - Number(h)} width="26" height="9" rx="3" fill="#2a1208" /></g>)}
        <circle cx="34" cy="126" r="23" fill="#fff8e8" /><circle cx="34" cy="126" r="14" fill="#e6dcd6" /><circle cx="90" cy="126" r="23" fill="#ffd08f" /><circle cx="90" cy="126" r="14" fill="#f0b45f" /><path d="M136 150v-26h46v26z" fill="#8f9fe0" /><path d="M146 124c-6 -28 10 -34 14 -14c6 -26 22 -14 12 14z" fill="#3f9b5f" /></g>
      {[330, 690].map((x, i) => <g key={x} className={css.lamp} style={{ animationDelay: `${-i}s` }}><path d={`M${x} 0v52`} stroke="#241015" strokeWidth="4" /><path d={`M${x - 34} 82q4 -32 34 -32t34 32z`} fill="#ffc22e" /><circle cx={x} cy="84" r="9" fill="#fff6d6" /><circle cx={x} cy="120" r="150" fill="url(#glow)" /></g>)}
      <g transform="translate(134 0)"><g className={css.ticket}><rect x="372" y="34" width="124" height="6" rx="3" fill="#d8dce4" /><path d="M382 40h104v66l-10 -7l-11 7l-10 -7l-11 7l-10 -7l-11 7l-10 -7l-11 7l-10 -7l-10 7z" fill="#fffaf0" />
        <text x="434" y="60" textAnchor="middle" className={css.ticketHead}>NEW ORDER</text><text x="434" y="78" textAnchor="middle" className={css.ticketText}>{dish.length > 17 ? `${dish.slice(0, 16)}…` : dish}</text></g></g>
      <g className={css.chef}>
        <path d="M338 400c-6 -92 8 -152 92 -152s98 60 92 152z" fill="url(#coat)" /><path d="M376 400v-86h108v86z" fill="#e23524" /><path d="M376 316q-8 -44 26 -66M484 316q8 -44 -26 -66" fill="none" stroke="#e23524" strokeWidth="9" />
        <path d="M402 246q28 26 56 0l-10 28l-18 -10l-18 10z" fill="#ffc22e" /><rect x="414" y="220" width="32" height="36" rx="12" fill="#b87748" />
        <g className={css.head}><circle cx="430" cy="188" r="43" fill="#d1925f" /><circle cx="387" cy="192" r="9" fill="#d1925f" /><circle cx="473" cy="192" r="9" fill="#d1925f" />
          <path d="M388 172q42 -22 84 0v-14h-84z" fill="#2a1208" /><path d="M384 164c-34 -44 10 -78 34 -56c12 -28 52 -20 50 6c32 -8 40 34 8 50z" fill="#fff" /><path d="M384 158h92v15q-46 -13 -92 0z" fill="#e6dcd6" />
          <g className={css.blink}><ellipse cx="415" cy="190" rx="4.5" ry="6" fill="#2a1208" /><ellipse cx="449" cy="190" rx="4.5" ry="6" fill="#2a1208" /></g>
          <path d="M408 178q7 -5 14 0M442 178q7 -5 14 0" stroke="#2a1208" strokeWidth="3.5" fill="none" strokeLinecap="round" /><path d="M414 206c6 -7 12 -5 16 -2c4 -3 10 -5 16 2c-6 5 -12 5 -16 2c-4 3 -10 3 -16 -2z" fill="#2a1208" /><path d="M421 215q9 8 18 0" stroke="#8c3a22" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <circle cx="401" cy="205" r="7" fill="#f4705b" opacity=".35" /><circle cx="459" cy="205" r="7" fill="#f4705b" opacity=".35" /></g>
        <path d="M362 290q-30 44 -42 -14" fill="none" stroke="#e6dcd6" strokeWidth="29" strokeLinecap="round" strokeLinejoin="round" />
        <Lamp /><circle cx="320" cy="266" r="15" fill="#d1925f" />
      </g>
      <rect y="372" width="920" height="88" fill="#3a1420" /><rect y="362" width="920" height="20" rx="4" fill="#ffd08f" /><rect y="380" width="920" height="6" fill="#241015" opacity=".5" />
      {cooking ? <>
        <rect x="548" y="350" width="156" height="14" rx="5" fill="#241015" />
        <circle cx="626" cy="330" r="120" fill="url(#glow)" className={css.flicker} />
        <g fill="url(#fire)">{[566, 588, 610, 632, 654, 676].map((x, i) => <path key={x} className={css.flame} style={{ animationDelay: `${-i * 0.13}s` }} d={`M${x} 352c-12 -10 -4 -20 2 -30c4 10 14 18 6 30z`} />)}</g>
        <g className={css.toss}><path d="M476 286q40 26 78 20" fill="none" stroke="#fff" strokeWidth="29" strokeLinecap="round" /><circle cx="560" cy="306" r="15" fill="#d1925f" /><path d="M556 306h48" stroke="#241015" strokeWidth="12" strokeLinecap="round" />
          <path d="M588 292h122c-6 26 -20 34 -44 34h-34c-24 0 -38 -8 -44 -34z" fill="#2b2b33" /><ellipse cx="649" cy="292" rx="61" ry="9" fill="#44444f" /><ellipse cx="649" cy="293" rx="50" ry="6" fill="#c8641f" /></g>
        {LEAVES.map((c, i) => <g key={i} className={css.food} style={{ animationDelay: `${-0.09 * i}s` }}><rect className={css.tumble} x={608 + i * 17} y="276" width="13" height="13" rx={i % 2 ? 7 : 3} fill={c} /></g>)}
        <g filter="url(#soft)" fill="#fff">{[612, 648, 684].map((x, i) => <circle key={x} className={css.steam} style={{ animationDelay: `${-i * 0.9}s` }} cx={x} cy="262" r="17" opacity=".5" />)}</g>
      </> : <>
        <rect x="528" y="350" width="190" height="14" rx="6" fill="#c98757" />
        <circle cx="634" cy="338" r="13" fill="#e23524" /><circle cx="660" cy="339" r="12" fill="#3f9b5f" /><circle cx="686" cy="338" r="13" fill="#f0730c" /><path d="M548 348l8 -8l9 8zM566 348l8 -8l9 8zM584 348l8 -8l9 8z" fill="#e23524" />
        <g className={step === "kitchen" ? css.chop : undefined}><path d="M476 290q34 22 66 26" fill="none" stroke="#fff" strokeWidth="29" strokeLinecap="round" /><circle cx="552" cy="318" r="15" fill="#d1925f" /><path d="M556 318h24" stroke="#241015" strokeWidth="11" strokeLinecap="round" /><path d="M578 311h56q-4 22 -30 23h-26z" fill="#e8edf4" /></g>
      </>}
      <g transform="translate(168 306)"><path d="M0 12h112q-6 46 -56 46t-56 -46z" fill="#7cc6b8" /><ellipse cx="56" cy="12" rx="56" ry="11" fill="#4f9f91" /><circle cx="34" cy="4" r="15" fill="#e23524" /><circle cx="62" cy="0" r="16" fill="#ffc22e" /><circle cx="86" cy="6" r="13" fill="#3f9b5f" /></g>
    </svg>
  );
}

/** A close-up of the ride. Nearer layers move faster. */
const RideCam = () => (
  <svg viewBox="0 0 300 190" preserveAspectRatio="xMidYMid slice" className={`${css.cam} ${css.moving}`} aria-hidden="true">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#8fd3ff" /><stop offset="1" stopColor="#fff0c9" /></linearGradient></defs>
    <rect width="300" height="190" fill="url(#sky)" /><circle cx="236" cy="44" r="20" fill="#ffd34d" />
    <g className={css.far}>{[0, 300].map((x) => <path key={x} transform={`translate(${x} 0)`} fill="#b9cfe6" d="M0 150v-60h34v-22h30v40h26v-58h34v44h40v-26h36v50h30v-34h34v24h36v42z" />)}</g>
    <g className={css.near}>{[0, 300].map((x) => <g key={x} transform={`translate(${x} 0)`}><path fill="#f4a46b" d="M10 150v-44h54v44z" /><path fill="#7cc6b8" d="M112 150v-56h50v56z" /><path fill="#f4705b" d="M210 150v-38h58v38z" />
      <path d="M8 106h58l-6 12h-46zM208 112h62l-6 12h-50z" fill="#fff" /><path d="M88 150v-22M186 150v-22M288 150v-22" stroke="#8a5a34" strokeWidth="5" /><circle cx="88" cy="118" r="16" fill="#3f9b5f" /><circle cx="186" cy="118" r="16" fill="#3f9b5f" /><circle cx="288" cy="118" r="16" fill="#3f9b5f" /></g>)}</g>
    <rect y="148" width="300" height="42" fill="#4b4654" /><path className={css.lane} d="M0 178h420" stroke="#fff" strokeWidth="4" strokeDasharray="30 30" />
    <g transform="translate(160 152) scale(.82)"><Scooter /></g>
    <path className={css.wind} d="M6 70h38M0 94h26M10 118h30" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".8" />
  </svg>
);

const CONFETTI = Array.from({ length: 28 }, (_, i) => ({ left: `${(i * 37) % 100}%`, background: LEAVES[i % LEAVES.length], animationDelay: `${(i % 7) * 0.12}s` }));

function caption(step: Scene["step"], shop: string) {
  switch (step) {
    case "sent": return ["Order sent", `Waiting for ${shop} to say yes`];
    case "kitchen": return ["Getting everything ready", "The chef is chopping the ingredients"];
    case "cooking": return ["Cooking now", "Your food is in the pan"];
    case "to_restaurant": return ["Rider heading to the restaurant", `On the way to ${shop}`];
    case "collecting": return ["Collecting your order", `The rider is at ${shop}`];
    case "riding": return ["On the way to you", "Follow the scooter to your door"];
    case "arrived": return ["Delivered", "Enjoy your food"];
  }
}

/** Shows what is happening now. The server's status decides the scene; the clock only moves things within it. */
export function Delivery({ order }: { order: Order }) {
  const [now, setNow] = useState(() => Date.now());
  const over = order.status === "DELIVERED" || order.status === "CANCELLED";
  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [over]);
  const elapsed = (now - Date.parse(order.placed_at)) / 1000;
  const scene = sceneAt(order.status as OrderStatus, elapsed);
  if (!scene) return null;
  const { step } = scene;
  const [title, detail] = caption(step, order.order.restaurant_name);
  const left = Math.max(Math.ceil(TIMELINE.at(-1)!.atSeconds - elapsed), 0);
  const inKitchen = step === "sent" || step === "kitchen" || step === "cooking";
  return (
    <section className={css.delivery} aria-label="What is happening now">
      <div key={inKitchen ? "kitchen" : "map"} className={css.stage}>
        {inKitchen ? <Kitchen step={step} dish={order.order.items[0]!.name} /> : <CityMap orderId={order.order_id} scene={scene} />}
      </div>
      {(step === "to_restaurant" || step === "riding") && <RideCam />}
      {step === "arrived" && <div className={css.confetti} aria-hidden="true">{CONFETTI.map((style, i) => <i key={i} style={style} />)}</div>}
      <div className={css.info}>
        <div key={step} className={css.words}><strong>{title}</strong><span>{detail}</span>{!inKitchen && <small>Drawn map, not live GPS</small>}</div>
        {step !== "arrived" && <div className={css.clock} role="timer" aria-label="Time left"><b>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</b>to go</div>}
      </div>
    </section>
  );
}
