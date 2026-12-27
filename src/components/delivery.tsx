"use client";

import { useEffect, useState } from "react";
import { sceneAt, type OrderStatus, type Scene } from "@/core/lifecycle";
import type { Order } from "./api";
import css from "./delivery.module.css";

/** Streets run along these lines. Each route is the rider's way to the restaurant, then to the door. */
const STREETS = { x: [80, 220, 360, 500, 640], y: [60, 150, 240] };
const ROUTES = [
  { pickup: "M80 150V240H220", drop: "M220 240H360V150H500V60H640", shop: [220, 240], home: [640, 60] },
  { pickup: "M80 150V60H220", drop: "M220 60V150H360V240H640", shop: [220, 60], home: [640, 240] },
  { pickup: "M80 240V150H220", drop: "M220 150H360V60H500V150H640", shop: [220, 150], home: [640, 150] },
] as const;
/** The same order always gets the same map. */
const routeOf = (orderId: string) => ROUTES[[...orderId].reduce((sum, c) => sum + c.charCodeAt(0), 0) % ROUTES.length]!;

function Scooter() {
  return (
    <g>
      <g className={css.bob}>
        <path d="M-52 -22h40l10 16h26l10 -44h10" fill="none" stroke="#c22316" strokeWidth="13" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M36 -50l12 -8" stroke="#2a1208" strokeWidth="6" strokeLinecap="round" />
        <path d="M-6 -34l18 6l-2 20" fill="none" stroke="#1d4e89" strokeWidth="13" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M-8 -38l8 -38" stroke="#17613a" strokeWidth="22" strokeLinecap="round" />
        <path d="M0 -70l22 18l18 -4" fill="none" stroke="#17613a" strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx="4" cy="-100" r="13" fill="#d99a6c" />
        <path d="M-12 -98a16 16 0 0 1 32 -4l-4 3h-14z" fill="#ffc22e" stroke="#2a1208" strokeWidth="2" />
        <rect x="-96" y="-88" width="72" height="54" rx="7" fill="#ffc22e" stroke="#2a1208" strokeWidth="3" />
        <text x="-60" y="-63" textAnchor="middle" className={css.ad}>AccioJob</text>
        <text x="-60" y="-47" textAnchor="middle" className={css.small}>India AI Open</text>
        <path d="M-70 -32h40" stroke="#2a1208" strokeWidth="5" strokeLinecap="round" />
      </g>
      {[-42, 44].map((x) => (
        <g key={x} transform={`translate(${x} -2)`}><g className={css.wheel}>
          <circle r="14" fill="#fff8e8" stroke="#2a1208" strokeWidth="7" /><path d="M-9 0h18M0 -9v18" stroke="#2a1208" strokeWidth="2" />
        </g></g>
      ))}
    </g>
  );
}

function Kitchen({ cooking }: { cooking: boolean }) {
  return (
    <>
      <rect width="420" height="260" fill="#ffe7ad" />
      <path d="M-900 60h2220M-900 110h2220M70 0v60M210 0v60M350 0v60M140 60v50M280 60v50" stroke="#f3d48a" strokeWidth="3" />
      <path d="M40 40h90M52 40v24M78 40v30M104 40v20" stroke="#6b5145" strokeWidth="6" strokeLinecap="round" />
      <g className={cooking ? css.bob : undefined}>
        <path d="M118 200v-46a40 40 0 0 1 80 0v46z" fill="#fff" stroke="#2a1208" strokeWidth="3" />
        <path d="M148 122l10 14l10 -14z" fill="#c22316" />
        <circle cx="158" cy="94" r="24" fill="#d99a6c" />
        <path d="M134 82c-16 -28 10 -40 22 -30c10 -14 42 -4 26 30z" fill="#fff" stroke="#2a1208" strokeWidth="3" />
        <circle cx="152" cy="96" r="2.6" /><circle cx="168" cy="96" r="2.6" /><path d="M152 105q8 6 15 0" fill="none" stroke="#2a1208" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M190 158l42 10" stroke="#fff" strokeWidth="17" strokeLinecap="round" /><circle cx="236" cy="169" r="9" fill="#d99a6c" />
      </g>
      <rect x="-900" y="200" width="2220" height="60" fill="#a8480a" /><rect x="-900" y="194" width="2220" height="12" fill="#2a1208" />
      {cooking ? <>
        <g className={css.pan}><path d="M240 168h30" stroke="#2a1208" strokeWidth="8" strokeLinecap="round" /><path d="M266 162h94q-6 24 -30 24h-34q-24 0 -30 -24z" fill="#2a1208" /></g>
        <g className={css.toss}><circle cx="296" cy="152" r="7" fill="#c22316" /><circle cx="314" cy="148" r="7" fill="#17613a" /><circle cx="331" cy="153" r="7" fill="#ffc22e" /></g>
        <path className={css.flame} d="M290 196q-6 -10 4 -14q0 8 6 14zM310 196q-6 -10 4 -14q0 8 6 14zM330 196q-6 -10 4 -14q0 8 6 14z" fill="#f0730c" />
        <path className={css.steam} d="M296 130q-8 -12 0 -22t0 -22M322 128q-8 -12 0 -22t0 -22" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      </> : <>
        <rect x="246" y="184" width="120" height="10" rx="4" fill="#d9a066" />
        <circle cx="282" cy="174" r="10" fill="#c22316" /><circle cx="306" cy="175" r="9" fill="#17613a" /><circle cx="330" cy="174" r="10" fill="#f0730c" />
      </>}
    </>
  );
}

const Tick = () => <path d="M-14 0l9 10l19 -21" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />;

function Street({ step }: { step: Scene["step"] }) {
  const moving = step === "to_restaurant" || step === "riding";
  return (
    <g className={moving ? css.moving : css.still}>
      <rect width="420" height="260" fill="#cfe6f5" /><circle cx="350" cy="50" r="24" fill="#ffc22e" />
      <g className={css.city}>
        {[0, 420].map((x) => (
          <path key={x} transform={`translate(${x} 0)`} fill="#9dbdd3"
            d="M10 206v-80h54v80zM80 206v-116h46v116zM142 206v-64h70v64zM230 206v-104h50v104zM296 206v-74h40v74zM350 206v-50h56v50z" />
        ))}
      </g>
      <rect y="204" width="420" height="56" fill="#4a4a52" />
      <path className={css.lane} d="M0 234h900" stroke="#fff" strokeWidth="4" strokeDasharray="34 26" />
      {step === "collecting" && <g>
        <rect x="262" y="84" width="150" height="122" fill="#fff8e8" stroke="#2a1208" strokeWidth="3" />
        <path d="M254 84h166v24q-14 14 -28 0q-14 14 -28 0q-14 14 -28 0q-14 14 -28 0q-14 14 -28 0q-14 14 -26 0z" fill="#c22316" />
        <rect x="284" y="134" width="46" height="72" fill="#5b2a6e" /><rect x="346" y="134" width="50" height="36" fill="#ffe7ad" stroke="#2a1208" strokeWidth="3" />
        <g className={css.bob}><path d="M352 146h30l4 26h-38z" fill="#a8480a" /><path d="M360 146q7 -14 14 0" fill="none" stroke="#2a1208" strokeWidth="3" /></g>
      </g>}
      {step === "arrived" && <g>
        <path d="M250 124l78 -54l78 54z" fill="#c22316" stroke="#2a1208" strokeWidth="3" /><rect x="268" y="124" width="120" height="82" fill="#fff8e8" stroke="#2a1208" strokeWidth="3" />
        <rect x="308" y="146" width="40" height="60" fill="#17613a" />
        <g transform="translate(328 100)"><circle r="24" fill="#17613a" /><Tick /></g>
      </g>}
      <g transform={`translate(${moving ? 220 : 140} 226)`}><Scooter /></g>
    </g>
  );
}

const Sent = () => (
  <>
    <rect x="-900" width="2220" height="260" fill="#ffc22e" />
    <g transform="translate(160 44)"><g className={css.bob}>
      <path d="M0 0h100v160l-16 -12l-17 12l-17 -12l-17 12l-17 -12l-16 12z" fill="#fff" stroke="#2a1208" strokeWidth="4" strokeLinejoin="round" />
      <path d="M20 34h60M20 58h60M20 82h36" stroke="#6b5145" strokeWidth="7" strokeLinecap="round" />
      <g transform="translate(88 118)"><circle r="26" fill="#17613a" /><Tick /></g>
    </g></g>
  </>
);

function CityMap({ orderId, scene }: { orderId: string; scene: Scene }) {
  const route = routeOf(orderId);
  const toShop = scene.step === "to_restaurant";
  const onWay = scene.step === "riding" || scene.step === "arrived";
  return (
    <svg viewBox="0 0 720 300" className={css.map} role="img" aria-label="Illustrated map with the rider, the restaurant and your door">
      <rect width="720" height="300" fill="#e6efd9" />
      <path d="M372 162h116v66h-116zM92 72h116v66h-116z" fill="#b9d8a0" /><path d="M652 -10v320h80v-320z" fill="#aed4ea" />
      <path d="M232 72h116v66h-116zM512 72h116v66h-116zM232 162h116v66h-116zM92 162h116v66h-116zM512 162h116v66h-116zM372 72h116v66h-116zM0 72h68v66h-68zM0 162h68v66h-68z" fill="#2a1208" opacity=".07" />
      {["#fff", "#e3ddcb"].map((colour, i) => (
        <path key={colour} d={STREETS.x.map((x) => `M${x} 0V300`).join("") + STREETS.y.map((y) => `M0 ${y}H652`).join("")}
          stroke={colour} strokeWidth={i ? 1.5 : 22} strokeDasharray={i ? "8 8" : undefined} fill="none" />
      ))}
      <path d={route.drop} pathLength={100} className={css.route} opacity=".35" />
      {toShop && <path d={route.pickup} className={css.route} opacity=".35" />}
      {onWay && <path d={route.drop} pathLength={100} className={css.done} strokeDasharray={`${scene.progress * 100} 100`} />}
      <g transform={`translate(${route.shop[0]} ${route.shop[1]})`}><circle r="19" fill="#a8480a" stroke="#fff" strokeWidth="4" />
        <path d="M-6 -9v7q3 4 6 0v-7M-3 0v10M6 -9q-5 6 0 10v9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></g>
      <g transform={`translate(${route.home[0]} ${route.home[1]})`}><circle r="19" fill="#17613a" stroke="#fff" strokeWidth="4" />
        <path d="M-10 0l10 -9l10 9M-6 -2v10h12v-10" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></g>
      <g className={css.rider} style={{ offsetPath: `path("${toShop ? route.pickup : route.drop}")`, offsetDistance: `${scene.progress * 100}%` }}>
        <circle r="26" fill="#ffc22e" stroke="#2a1208" strokeWidth="3" /><g transform="translate(4 16) scale(.3)"><Scooter /></g>
      </g>
    </svg>
  );
}

function caption(step: Scene["step"], shop: string) {
  switch (step) {
    case "sent": return ["Order sent", `Waiting for ${shop} to say yes`];
    case "kitchen": return ["Getting ready", "The chef is laying out the ingredients"];
    case "cooking": return ["Cooking now", "Your food is in the pan"];
    case "to_restaurant": return ["Rider on the way to the restaurant", `Heading to ${shop}`];
    case "collecting": return ["Collecting your order", `The rider is waiting at ${shop}`];
    case "riding": return ["On the way to you", "Follow the scooter on the map"];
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
  const scene = sceneAt(order.status as OrderStatus, (now - Date.parse(order.placed_at)) / 1000);
  if (!scene) return null;
  const { step } = scene;
  const [title, detail] = caption(step, order.order.restaurant_name);
  const withMap = ["to_restaurant", "collecting", "riding", "arrived"].includes(step);
  return (
    <section className={css.delivery} aria-label="What is happening now">
      <div className={`${css.scenes} ${withMap ? css.two : ""}`}>
        <svg viewBox="0 0 420 260" className={css.scene} aria-hidden="true">
          {step === "sent" ? <Sent /> : step === "kitchen" || step === "cooking" ? <Kitchen cooking={step === "cooking"} /> : <Street step={step} />}
        </svg>
        {withMap && <CityMap orderId={order.order_id} scene={scene} />}
      </div>
      <p><strong>{title}</strong><span>{detail}{withMap && ". The map is a drawing, not live GPS."}</span></p>
    </section>
  );
}
