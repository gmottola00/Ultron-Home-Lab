import { useEffect, useRef } from "react";
import { Metal, mix, polyline, stillness } from "../../lib/wire/metal";

const Y = 156;
const HEIGHT = 312;

/** Two sockets and two loose cables. Each choice pulls one tight; with both, the wire is whole and the eye lights up. */
export function Bench({ code, app, left, right }: { code: boolean; app: boolean; left: [string, string]; right: [string, string] }) {
  const host = useRef<HTMLDivElement>(null);
  const to = useRef({ code: 0, app: 0 });
  const wake = useRef(() => {});

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const metal = new Metal(el);
    metal.canvas.style.top = "-72px";
    // Fades out below the title, and at the sides where the page is wider than the bench.
    const down = "linear-gradient(transparent 24%, black 40%, black 70%, transparent)";
    const across = "linear-gradient(90deg, transparent, black 14%, black 86%, transparent)";
    metal.canvas.style.maskImage = `${down}, ${across}`;
    metal.canvas.style.maskComposite = "intersect";
    const now = { code: 0, app: 0 };
    let frame = 0;

    const draw = () => {
      const width = el.clientWidth;
      const from = width * 0.26;
      const end = width * 0.74;
      const middle = width / 2;
      metal.resize(width, HEIGHT);
      metal.eye = [end, Y, now.app * 0.7];
      metal.paint(() => {
        const cable = (x: number, dir: number, tight: number) => {
          const tipX = mix(x + dir * width * 0.1, middle, tight);
          const tipY = mix(Y + 44, Y, tight);
          const path = new Path2D();
          path.moveTo(x, Y);
          path.bezierCurveTo(x + dir * width * 0.12, Y, mix(x + dir * width * 0.13, tipX - dir * width * 0.08, tight), mix(Y + 4, Y, tight), tipX, tipY);
          metal.tube(path, 7);
          metal.tube(polyline([[tipX - mix(0, dir, tight) * 12, tipY - mix(1, 0, tight) * 12], [tipX, tipY]]), 11, { cap: "butt", lift: 1 });
        };
        cable(from + 24, 1, now.code);
        cable(end - 24, -1, now.app);
        metal.tube(polyline([[-20, Y], [from - 24, Y]]), 7);
        metal.tube(polyline([[end + 24, Y], [width + 20, Y]]), 7);
        for (const x of [from, end]) {
          const socket = new Path2D();
          socket.arc(x, Y, 24, 0, 7);
          metal.tube(socket, 8);
        }
        metal.ball(from, Y, mix(6, 11, now.code));
        metal.ball(end, Y, mix(6, 11, now.app), { hot: now.app });
        for (const x of [from - 44, end + 44]) metal.tube(polyline([[x - 4, Y], [x + 4, Y]]), 10.5, { cap: "butt" });
      });
    };
    const step = () => {
      frame = 0;
      const speed = stillness() ? 1 : 0.13;
      let busy = false;
      for (const side of ["code", "app"] as const) {
        const gap = to.current[side] - now[side];
        if (Math.abs(gap) > 0.004) {
          now[side] += gap * speed;
          busy = true;
        } else now[side] = to.current[side];
      }
      draw();
      if (busy) frame = requestAnimationFrame(step);
    };
    wake.current = () => {
      frame ||= requestAnimationFrame(step);
    };
    const observer = new ResizeObserver(() => wake.current());
    observer.observe(el);
    return () => {
      wake.current = () => {};
      cancelAnimationFrame(frame);
      observer.disconnect();
      metal.destroy();
    };
  }, []);

  useEffect(() => {
    to.current = { code: Number(code), app: Number(app) };
    wake.current();
  }, [code, app]);

  return (
    <div ref={host} className="relative -mx-5 bg-ink-950 h-52 sm:-mx-8 md:mx-auto md:max-w-3xl">
      {[left, right].map(([name, line], i) => (
        <p key={i} className={`absolute top-36 w-[44%] text-center text-sm leading-5 text-ink-400 ${i ? "right-[4%]" : "left-[4%]"}`}>
          <span className="block truncate text-base font-semibold text-white">{name}</span>
          {line}
        </p>
      ))}
    </div>
  );
}
