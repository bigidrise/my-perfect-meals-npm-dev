import "@fontsource/playfair-display/700.css";
import "@fontsource/kaushan-script/400.css";

const gold = {
  backgroundImage: "linear-gradient(180deg, #fff1b8 0%, #e9bd55 45%, #a8741f 62%, #f3d27a 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
} as const;

/**
 * The Signature Kitchen marquee with the chef's own name. The artwork is
 * kitchen-marquee-hero.png with only the "CHEF (Your Name)" line removed.
 */
export function ChefStudioMarquee({ displayName }: { displayName: string }) {
  // Avoid "CHEF Chef Marco".
  const name = displayName.replace(/^\s*chef\s+/i, "").trim() || displayName;
  const size = Math.min(10, 72 / (3.3 + 0.5 * name.length));

  return (
    <div className="relative w-full aspect-[2/1]" style={{ containerType: "inline-size" }}>
      <img src="/images/chef-studio-marquee.jpg" alt="Welcome to Signature Kitchen"
        className="absolute inset-0 h-full w-full object-cover" />
      <h1 aria-label={`Chef ${name}`}
        className="absolute inset-x-[10%] top-[52.5%] -translate-y-1/2 flex items-baseline justify-center gap-[0.25em] text-center leading-tight"
        style={{ fontSize: `${size}cqw` }}>
        <span style={{ ...gold, fontFamily: "'Playfair Display', Georgia, serif", fontWeight: 700 }}>CHEF</span>
        <span className="min-w-0 break-words px-[0.1em] py-[0.1em]"
          style={{ ...gold, fontFamily: "'Kaushan Script', cursive" }}>{name}</span>
      </h1>
    </div>
  );
}
