import { redirect } from "next/navigation";

// This page only redirects; there is no UI to validate for instant navigation.
export const instant = false;

export default function Home() {
  redirect("/library");
}
