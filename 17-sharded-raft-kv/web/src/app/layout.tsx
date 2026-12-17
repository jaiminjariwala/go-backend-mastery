import type { Metadata } from "next";
import "@fontsource-variable/figtree";
import "./globals.css";
export const metadata: Metadata = {
  title: "Sharded Distributed Database with Raft Consensus",
  description:
    "Explore a sharded key-value store built in Go. Follow requests, watch Raft elect a leader, and test how the database recovers from failures.",
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
