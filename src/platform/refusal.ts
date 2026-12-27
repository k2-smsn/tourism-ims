// Thrown when a rule says no. The message is shown to the person, so it says what is wrong and what to do.
// Any other error is a fault of the system and its details are never shown.
export class Refusal extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = 'Refusal';
  }
}
