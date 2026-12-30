import express from "express";
import request from "supertest";
import { readFileSync } from "fs";
import { buildShoppingList } from "../services/shopping-list/list-builder";

test("weekly shopping list routes require sign-in", () => {
  const source = readFileSync("server/routes/weekBoard.ts", "utf8");
  expect(source).toContain('app.get("/api/shopping-list/:weekStartISO", requireAuth,');
  expect(source).toContain('app.delete("/api/shopping-list/:weekStartISO/item", requireAuth,');
});

test("week-board list keeps cut, raw or cooked state, units and unclear amounts", () => {
  const meal = (ingredients: any[]) => ({ title: "Synthetic", ingredients });
  const list = buildShoppingList({ lists: { breakfast: [], snacks: [], lunch: [meal([
    { item: "chicken thighs", amount: "1", unit: "lb" }, { item: "chicken breast", amount: "8 oz" },
    { item: "chicken thighs", amount: "8", unit: "oz" }, { item: "cooked rice", amount: "1", unit: "cup" },
    { item: "rice", amount: "½", unit: "cup" }, { item: "milk", amount: "1/2", unit: "cup" },
    { item: "milk", amount: "8", unit: "tbsp" }, { item: "milk", amount: "1", unit: "lb" },
    { item: "basil", amount: "to taste" }, { item: "lemons", amount: "2 to 3" },
  ])], dinner: [] } } as any);
  expect(list.groceries.filter(g => !g.name.startsWith("Lemon")).map(g => [g.name, g.quantity, g.unit])).toEqual([
    ["Chicken Breast", "8", "oz"], ["Chicken Thighs", "1.5", "lb"],
    ["Cooked Rice", "1", "cup"], ["Milk", "1", "cup"], ["Milk", "1", "lb"], ["Rice", "0.5", "cup"],
  ]);
  expect(list.groceries.find(g => g.name === "Lemons")!.amount).toBe("2 to 3");
});
