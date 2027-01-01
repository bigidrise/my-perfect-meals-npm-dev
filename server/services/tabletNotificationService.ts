import { pushToUser, pushToCoachOfClient } from "./pushNotify";

export function notifyClientOfMessage(clientUserId: string): void {
  pushToUser(clientUserId, {
    title: "New message from your coach",
    body: "You have a new message in your coaching tablet.",
    url: "/dashboard?open=messages",
  }).catch((err) =>
    console.error("Tablet notification to client failed:", err)
  );
}

export function notifyProfessionalOfMessage(
  clientUserId: string,
  clientName: string
): void {
  pushToCoachOfClient(clientUserId, {
    title: `New message from client: ${clientName}`,
    body: "A client sent you a message in the coaching tablet.",
    url: "/pro/clients",
  }).catch((err) =>
    console.error("Tablet notification to professional failed:", err)
  );
}
