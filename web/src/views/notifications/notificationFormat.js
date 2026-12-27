import { isVirtualSource } from "@constants";

export function notificationAppearance(item) {
  if (item.type === "invitation" || item.type === "collaboration_request") return { icon: "people-outline", category: "Collaboration", color: "bg-violet-500/10 text-violet-600" };
  if (item.type === "course_failed" || item.type === "course_interrupted") return { icon: "alert-circle-outline", category: "Creation update", color: "bg-dr-danger/10 text-dr-danger" };
  return { icon: "book-outline", category: "Creation update", color: "bg-dr-success/10 text-dr-success" };
}

export function labelFor(item) {
  switch (item.type) {
    case "course_succeeded":
      return `Your ${isVirtualSource(item.source) ? "Virtual" : "course"} “${item.courseTitle}” is ready.`;
    case "course_failed":
      return `Creation of “${item.courseTitle}” failed.`;
    case "course_interrupted":
      return `Creation of “${item.courseTitle}” was interrupted.`;
    case "invitation":
      return `@${item.actorUsername} invited you to collaborate on “${item.courseTitle}”.`;
    case "collaboration_request":
      return `@${item.actorUsername} requested to collaborate on “${item.courseTitle}”.`;
    default:
      return "Notification";
  }
}

export function displayTime(value) {
  const date = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
