"use client";

import { useState, useEffect } from "react";

/**
 * Hook to detect if the screen is mobile-sized
 * @param breakpoint - Width in pixels below which is considered mobile (default 640)
 */
export function useIsMobile(breakpoint = 640): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < breakpoint);
    checkMobile(); // Initial check
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, [breakpoint]);

  return isMobile;
}

/**
 * Returns "1fr" on desktop, "1fr" on mobile (for single column)
 * Useful for grid layouts that should stack on mobile
 */
export function useResponsiveColumns(
  desktopCols: string,
  mobileCols = "1fr"
): string {
  const isMobile = useIsMobile();
  return isMobile ? mobileCols : desktopCols;
}
