export default (chef) => {
  let total = 0;

  chef.method(
    "stir",
    (by) => {
      total += Number(by) || 0;
      chef.emit("stirred", total);

      return total;
    },
    { access: "read" },
  );

  chef.method("total", () => total, { access: "read" });
  chef.method("mark", (text) => console.error(`ATTEMPT ${text}`), { access: "read" });
  chef.method("secret", () => "only for admin", { access: "admin" });
};
