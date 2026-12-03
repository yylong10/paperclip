var SPACE = (n: number) => `calc(var(--spacing, 0.25rem) * ${n})`;
import css from "./styles.css";
function BoardroomStyles() {
  return <style data-boardroom-styles={""}>{css}</style>;
}
export { SPACE, css, BoardroomStyles };
