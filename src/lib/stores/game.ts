import { writable, derived } from 'svelte/store';


export const balance = writable(1000);
export const bet = writable(10);


export const canSpin = derived([balance, bet], ([$balance, $bet]) => $balance >= $bet && $bet > 0);


export function changeBet(delta: number) {
bet.update((b) => Math.max(1, b + delta));
}


export function pay(amount: number) {
if (amount <= 0) return;
balance.update((b) => b + amount);
}


export function wager(amount: number) {
if (amount <= 0) return false;
let ok = false;
balance.update((b) => {
if (b >= amount) {
ok = true;
return b - amount;
}
return b;
});
return ok;
}