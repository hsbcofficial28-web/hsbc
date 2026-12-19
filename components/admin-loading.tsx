"use client";
export function LoadingLabel({ children }: { children: React.ReactNode }) { return <span className="admin-loading-label" role="status"><span className="admin-spinner" aria-hidden="true" />{children}</span>; }
