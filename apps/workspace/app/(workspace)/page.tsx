import { ApplicationFrame } from "@/features/workspace/ApplicationFrame"
import { WorkspaceOverview } from "@/features/workspace/WorkspaceOverview"

export default function WorkspaceHome() {
  return <ApplicationFrame className="today-home-frame"><WorkspaceOverview /></ApplicationFrame>
}
