/** The tab Plans in its shape, while its first answer is on its way. */
const BONES = ["a", "b", "c", "d", "e", "f"];

export const Loading = () => (
  <div className="ofs-plans" role="status">
    <span className="kit-spoken">Loading the plans</span>
    <div className="ofs-plans-sum" aria-hidden="true">
      <span className="ofs-plans-bone" />
    </div>
    <div className="ofs-plans-list" aria-hidden="true">
      {BONES.map((bone) => (
        <div key={bone} className="ofs-plans-plan ofs-plans-head">
          <span className="ofs-plans-bone" data-look="mark" />
          <span className="ofs-plans-bone" />
        </div>
      ))}
    </div>
  </div>
);
