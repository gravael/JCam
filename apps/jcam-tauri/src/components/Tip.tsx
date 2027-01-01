import * as Tooltip from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";

interface TipProps {
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  children: ReactNode;
}

export function Tip({ label, shortcut, side = "top", children }: TipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={8}
          className="z-50 px-2.5 py-1 rounded-md bg-[#161920] border border-[#282d38] shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex items-center gap-2 text-[11px] text-[#eceef2] select-none"
        >
          <span>{label}</span>
          {shortcut && (
            <kbd className="font-telemetry text-[10px] px-1 py-0.5 rounded bg-[#0c0e12] border border-[#262b36] text-[#8d94a3]">
              {shortcut}
            </kbd>
          )}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
