import type { Metadata } from "next";
import { Workspace } from "@/components/playground/workspace";

export const metadata: Metadata = {
  title: "Agent Workspace",
  description: "Run an authorized autonomous agent and inspect its spending, settlement and delivered data.",
};

export default function PlaygroundPage() {
  return <Workspace />;
}
