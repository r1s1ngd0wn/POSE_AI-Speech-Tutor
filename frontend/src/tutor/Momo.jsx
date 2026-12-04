// Momo, the little orange dragon with headphone ears. Five states: hello, listening, thinking, happy, comfort.
// Comfort is the "could not hear you" face. Momo is never disappointed.
const C = { o: "#FF7A45", od: "#E85D2A", sun: "#FFC93C", sky: "#2BB3F3", skys: "#D6F0FD", ink: "#2B2D42", pink: "#FF6B8B", leaf: "#34C77B", gr: "#8B6CF6", grs: "#ECE6FF", cream: "#FFE3D6" };

const Line = ({ d, c, w = 5 }) => <path d={d} stroke={c} strokeWidth={w} fill="none" strokeLinecap="round" />;
const Arm = ({ d }) => <Line d={d} c={C.o} w={18} />;
const Spark = ({ x, y, s, c = C.sun }) => (
  <path d={`M${x} ${y - s} Q${x} ${y} ${x + s} ${y} Q${x} ${y} ${x} ${y + s} Q${x} ${y} ${x - s} ${y} Q${x} ${y} ${x} ${y - s}Z`} fill={c} />
);

function Eyes({ dx = 0, dy = 0, ry = 19 }) {
  return (
    <g>
      <ellipse cx="96" cy="104" rx="17" ry={ry} fill="#fff" /><ellipse cx="144" cy="104" rx="17" ry={ry} fill="#fff" />
      <circle cx={98 + dx} cy={107 + dy} r="11" fill={C.ink} /><circle cx={146 + dx} cy={107 + dy} r="11" fill={C.ink} />
      <circle cx={102 + dx} cy={101 + dy} r="4" fill="#fff" /><circle cx={150 + dx} cy={101 + dy} r="4" fill="#fff" />
    </g>
  );
}

const STATES = {
  hello: { cups: C.sky, eyes: <Eyes />,
    mouth: <g><path d="M106 132 Q120 152 134 132 Z" fill={C.ink} /><path d="M112 141 Q120 147 128 141 Q120 137 112 141Z" fill={C.pink} /></g>,
    arms: <g><Arm d="M74 178 Q60 196 70 210" /><Arm d="M166 174 Q196 162 204 130" /></g>,
    front: <g><Line d="M214 112 Q222 122 214 132" c={C.sun} /><Line d="M224 104 Q236 122 224 140" c={C.sun} /></g> },
  listening: { cups: C.leaf, eyes: <Eyes dy={-1} ry={20} />,
    mouth: <ellipse cx="120" cy="138" rx="8" ry="7" fill={C.ink} />,
    arms: <g><Arm d="M76 172 Q42 162 46 132" /><Arm d="M164 172 Q198 162 194 132" /></g>,
    front: <g><Line d="M22 92 Q12 106 22 120" c={C.leaf} /><Line d="M12 82 Q-2 106 12 130" c={C.leaf} /><Line d="M218 92 Q228 106 218 120" c={C.leaf} /><Line d="M228 82 Q242 106 228 130" c={C.leaf} /></g> },
  thinking: { cups: C.sky, eyes: <Eyes dx={4} dy={-6} />,
    mouth: <Line d="M108 138 Q116 134 122 138 Q128 142 134 137" c={C.ink} />,
    arms: <g><Arm d="M74 178 Q60 196 70 210" /><Arm d="M168 178 Q158 160 140 160" /></g>,
    front: <g><circle cx="180" cy="56" r="4" fill={C.gr} /><circle cx="190" cy="42" r="6" fill={C.gr} /><ellipse cx="210" cy="20" rx="28" ry="18" fill={C.grs} stroke={C.gr} strokeWidth="3" /><circle cx="200" cy="20" r="3.5" fill={C.gr} /><circle cx="210" cy="20" r="3.5" fill={C.gr} /><circle cx="220" cy="20" r="3.5" fill={C.gr} /></g> },
  happy: { cups: C.sky,
    eyes: <g><Line d="M82 108 Q96 90 110 108" c={C.ink} w={6} /><Line d="M130 108 Q144 90 158 108" c={C.ink} w={6} /></g>,
    mouth: <g><path d="M100 130 Q120 166 140 130 Z" fill={C.ink} /><ellipse cx="120" cy="148" rx="10" ry="6" fill={C.pink} /></g>,
    arms: <g><Arm d="M74 170 Q50 150 46 118" /><Arm d="M166 170 Q190 150 194 118" /></g>,
    front: <g><Spark x={28} y={58} s={12} /><Spark x={214} y={64} s={14} /><Spark x={24} y={170} s={9} c={C.pink} /><Spark x={220} y={176} s={9} c={C.sky} /><Spark x={120} y={14} s={8} /></g> },
  comfort: { cups: C.sky, eyes: <Eyes dy={2} ry={17} />,
    brows: <g><Line d="M84 82 Q94 76 106 76" c={C.od} w={4} /><Line d="M134 76 Q146 76 156 82" c={C.od} w={4} /></g>,
    mouth: <Line d="M108 134 Q120 144 132 134" c={C.ink} />,
    arms: <g><Arm d="M74 178 Q90 202 110 200" /><Arm d="M166 178 Q150 202 130 200" /></g>,
    front: <path d="M120 212 C98 198 102 180 113 182 C117 183 120 187 120 190 C120 187 123 183 127 182 C138 180 142 198 120 212Z" fill={C.pink} /> },
};


// Costumes Momo can wear, unlocked by practice (see the backend's progress rules). Decoration only:
// a costume is drawn over the same Momo and changes nothing else on the screen.
export const COSTUMES = {
  party_hat: { label: "Party hat", icon: "🎉",
    art: <g><path d="M120 -2 L96 44 L144 44Z" fill={C.pink} /><path d="M104 30 L136 30" stroke={C.sun} strokeWidth="6" strokeLinecap="round" /><circle cx="120" cy="-6" r="9" fill={C.sun} /></g> },
  scarf: { label: "Stripy scarf", icon: "🧣",
    art: <g><path d="M74 166 Q120 190 166 166 L166 184 Q120 208 74 184Z" fill={C.sky} /><path d="M96 176 L100 196" stroke={C.skys} strokeWidth="7" strokeLinecap="round" /><path d="M140 176 L144 196" stroke={C.skys} strokeWidth="7" strokeLinecap="round" /></g> },
  sunglasses: { label: "Cool sunglasses", icon: "🕶️",
    art: <g><rect x="74" y="88" width="42" height="30" rx="12" fill={C.ink} /><rect x="126" y="88" width="42" height="30" rx="12" fill={C.ink} /><path d="M116 100 L126 100" stroke={C.ink} strokeWidth="7" /></g> },
  cape: { label: "Hero cape", icon: "🦸",
    art: <g><path d="M78 150 C60 190 66 222 92 232 L120 196 L148 232 C174 222 180 190 162 150Z" fill={C.gr} opacity="0.9" /><path d="M78 150 Q120 168 162 150" stroke={C.grs} strokeWidth="8" fill="none" strokeLinecap="round" /></g> },
  crown: { label: "Word crown", icon: "👑",
    art: <g><path d="M78 40 L90 14 L104 34 L120 6 L136 34 L150 14 L162 40Z" fill={C.sun} stroke={C.sun} strokeWidth="6" strokeLinejoin="round" /><circle cx="120" cy="24" r="5" fill={C.pink} /></g> },
  wizard_hat: { label: "Wizard hat", icon: "🪄",
    art: <g><path d="M120 -18 L84 48 L156 48Z" fill={C.gr} /><path d="M78 46 L162 46" stroke={C.grs} strokeWidth="12" strokeLinecap="round" /><circle cx="112" cy="26" r="5" fill={C.sun} /><circle cx="130" cy="38" r="4" fill={C.sun} /></g> },
  flower_crown: { label: "Flower crown", icon: "🌸",
    art: <g><path d="M72 46 Q120 18 168 46" stroke={C.leaf} strokeWidth="8" fill="none" strokeLinecap="round" /><circle cx="84" cy="42" r="10" fill={C.pink} /><circle cx="120" cy="26" r="11" fill={C.sun} /><circle cx="156" cy="42" r="10" fill={C.gr} /></g> },
  pirate_hat: { label: "Pirate hat", icon: "🏴‍☠️",
    art: <g><path d="M58 52 Q120 -4 182 52 Q120 36 58 52Z" fill={C.ink} /><circle cx="120" cy="30" r="7" fill="#fff" /><path d="M110 42 L130 42" stroke="#fff" strokeWidth="5" strokeLinecap="round" /></g> },
  chef_hat: { label: "Chef hat", icon: "👨‍🍳",
    art: <g><rect x="80" y="30" width="80" height="24" rx="8" fill="#fff" stroke="#E6E1DA" strokeWidth="3" /><circle cx="90" cy="22" r="18" fill="#fff" /><circle cx="120" cy="12" r="22" fill="#fff" /><circle cx="152" cy="22" r="18" fill="#fff" /></g> },
  space_helmet: { label: "Space helmet", icon: "🧑‍🚀",
    art: <g><circle cx="120" cy="104" r="74" fill={C.skys} opacity="0.55" stroke="#fff" strokeWidth="5" /><path d="M86 58 Q110 44 134 50" stroke="#fff" strokeWidth="7" fill="none" strokeLinecap="round" /></g> },
  headphones_gold: { label: "Golden headphones", icon: "🎧",
    art: <g><path d="M46 100 C46 0 194 0 194 100" stroke={C.sun} strokeWidth="12" fill="none" strokeLinecap="round" /><rect x="30" y="80" width="32" height="50" rx="15" fill={C.sun} /><rect x="178" y="80" width="32" height="50" rx="15" fill={C.sun} /></g> },
  winter_hat: { label: "Winter hat", icon: "🧢",
    art: <g><rect x="66" y="34" width="108" height="22" rx="11" fill="#fff" /><path d="M76 38 Q120 -6 164 38Z" fill={C.sky} /><circle cx="120" cy="-6" r="12" fill="#fff" /></g> },
  glasses: { label: "Reading glasses", icon: "🤓",
    art: <g><circle cx="96" cy="104" r="26" fill="none" stroke={C.ink} strokeWidth="6" /><circle cx="146" cy="104" r="26" fill="none" stroke={C.ink} strokeWidth="6" /><path d="M122 104 L120 104" stroke={C.ink} strokeWidth="6" /><path d="M70 100 L52 94" stroke={C.ink} strokeWidth="5" strokeLinecap="round" /><path d="M172 100 L190 94" stroke={C.ink} strokeWidth="5" strokeLinecap="round" /></g> },
  star_wand: { label: "Star wand", icon: "🪄",
    art: <g><path d="M186 150 L214 70" stroke={C.cream} strokeWidth="9" strokeLinecap="round" /><path d="M216 44 L224 62 L244 64 L229 78 L233 98 L216 88 L199 98 L203 78 L188 64 L208 62Z" fill={C.sun} /></g> },
  bow_tie: { label: "Smart bow tie", icon: "🎀",
    art: <g><path d="M120 164 L92 150 L92 182Z" fill={C.pink} /><path d="M120 164 L148 150 L148 182Z" fill={C.pink} /><circle cx="120" cy="166" r="9" fill={C.od} /></g> },
};

export default function Momo({ state = "hello", size = 160, className = "", title, costume = null }) {
  const s = STATES[state] || STATES.hello;
  const outfit = costume ? COSTUMES[costume] : null;
  return (
    <svg className={`mt-momo ${className}`} width={size} height={size} viewBox="-10 -4 260 244" role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <ellipse cx="120" cy="230" rx="66" ry="7" fill={C.ink} opacity="0.08" />
      <path d="M166 200 C198 204 214 186 208 162 C224 172 228 198 208 212 C194 222 174 216 160 208Z" fill={C.od} />
      <path d="M68 166 C42 156 36 182 52 192 C60 182 66 176 74 178Z" fill={C.sun} /><path d="M172 166 C198 156 204 182 188 192 C180 182 174 176 166 178Z" fill={C.sun} />
      <ellipse cx="120" cy="184" rx="56" ry="42" fill={C.o} /><ellipse cx="120" cy="192" rx="34" ry="26" fill={C.cream} />
      <ellipse cx="94" cy="224" rx="18" ry="9" fill={C.od} /><ellipse cx="146" cy="224" rx="18" ry="9" fill={C.od} />
      <path d="M70 62 L72 32 L94 48Z" fill={C.sun} stroke={C.sun} strokeWidth="8" strokeLinejoin="round" /><path d="M146 48 L168 32 L170 62Z" fill={C.sun} stroke={C.sun} strokeWidth="8" strokeLinejoin="round" />
      <circle cx="120" cy="104" r="70" fill={C.o} /><ellipse cx="94" cy="60" rx="18" ry="8" fill="#fff" opacity="0.28" />
      <path d="M46 100 C46 0 194 0 194 100" stroke={s.cups} strokeWidth="10" fill="none" strokeLinecap="round" />
      <rect x="32" y="82" width="28" height="46" rx="14" fill={s.cups} /><rect x="180" y="82" width="28" height="46" rx="14" fill={s.cups} />
      <rect x="52" y="90" width="10" height="30" rx="5" fill={C.skys} /><rect x="178" y="90" width="10" height="30" rx="5" fill={C.skys} />
      {s.eyes}{s.brows}
      <ellipse cx="72" cy="130" rx="11" ry="7" fill={C.pink} opacity="0.45" /><ellipse cx="168" cy="130" rx="11" ry="7" fill={C.pink} opacity="0.45" />
      {s.mouth}{s.arms}{s.front}{outfit?.art}
    </svg>
  );
}

export function Logo({ size = "lg" }) {
  const big = size === "lg";
  return (
    <span className={`mt-logo mt-logo-${size}`}>
      <Momo state="hello" size={big ? 96 : 40} />
      <span className="mt-logo-word" aria-label="Momo Talk"><b>Momo</b> <i>Talk</i></span>
    </span>
  );
}
