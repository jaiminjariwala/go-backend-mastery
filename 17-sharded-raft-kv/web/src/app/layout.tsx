import type { Metadata } from "next";
import "@fontsource-variable/figtree";
import "./globals.css";
export const metadata: Metadata = {
  title: "Distributed Database Playground",
  description:
    "Save a row, stop a server, and see how a distributed database recovers.",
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
