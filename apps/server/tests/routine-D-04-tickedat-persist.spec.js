process.env.ENCRYPTION_KEY = 'routine-d04-tickedat-test-key';

const { RoutineModel } = require('../src/schema/RoutineSchema');
const { RoutineItemModel } = require('../src/schema/RoutineItemSchema');

// routineDate writes the whole day with `$set: { tasklist }` (resolvers/
// routine.js), and the array it writes is made of routineItem documents, not
// of day subdocuments. Mongoose therefore casts every item through
// `routines.tasklist` on the way out, and a path missing from
// RoutineItemSchema is dropped there without an error. routineTickedAt.spec.js
// mocks findOneAndUpdate, so it proves the copy loop carries `tickedAt` but
// not that the write keeps it: dropping the schema path would bring the whole
// symptom back (every /home read erases the tick time, so the cue engine can
// never learn a usual time) with that test still green.
const TICKED_AT = new Date('2026-11-01T02:41:00Z');

describe('the day document persists tickedAt', () => {
  const tickedTemplate = () => {
    const item = new RoutineItemModel({ name: 'Wind-down', time: '21:30' });
    item.ticked = true;
    item.tickedAt = TICKED_AT;
    return item;
  };

  it('keeps the tick time when a routineItem is cast into routines.tasklist', () => {
    const [task] = RoutineModel.schema.path('tasklist').cast([tickedTemplate()]);

    expect(task.ticked).toBe(true);
    expect(task.tickedAt).toEqual(TICKED_AT);
  });

  it('stores the tick time on the document Mongo receives', () => {
    const day = new RoutineModel({
      date: '01-11-2026',
      email: 'user@example.com',
      tasklist: [tickedTemplate()],
    });

    expect(day.toObject().tasklist[0].tickedAt).toEqual(TICKED_AT);
  });
});
