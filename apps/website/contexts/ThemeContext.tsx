'use client';

import { useEffect } from 'react';

/**
 * The SHL website is always shown in its dark theme. There is no theme switch and a visitor's
 * saved preference or system setting is ignored, so every page looks the same for everyone.
 */
export function ThemeProvider({ children }:
{ children: React.ReactNode })
{
  useEffect(() =>
  {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
    try
    { window.localStorage.removeItem('theme'); } catch
    {                           }
  }, []);

  return <>{children}</>;
}
