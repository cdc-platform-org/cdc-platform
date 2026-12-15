/**
 * Texts of the Aia guided tour (coachmarks) in the Design Studio.
 * en/ka written by hand; every other site locale falls back to English.
 * Step texts are keyed by the scenario/step ids in scenarios.ts.
 * The teacher's user-facing name is Aia (ka: აია), see CLAUDE.md.
 */
import type { StudioMode } from '../editorBridge';

export interface StepText { title: string; body: string }

export interface TourStrings {
  guide: string;
  guideHint: string;
  stepOf: (n: number, total: number) => string;
  next: string;
  back: string;
  finish: string;
  restart: string;
  close: string;
  task: string;
  orClick: string;
  notVisible: string;
  doneTitle: string;
  doneBody: string;
  steps: Record<StudioMode, Record<string, StepText>>;
}

const EN: TourStrings = {
  guide: 'Aia guide',
  guideHint: 'Step-by-step hints: where to click next',
  stepOf: (n, total) => `Step ${n} of ${total}`,
  next: 'Next step',
  back: 'Back',
  finish: 'Finish',
  restart: 'Start again',
  close: 'Close the guide',
  task: 'Your task from the lesson',
  orClick: 'Do it in the editor, or press "Next step".',
  notVisible: 'This panel is hidden on a narrow screen. Widen the window or go full screen.',
  doneTitle: 'Well done!',
  doneBody: 'You know the basic tools now. Finish the lesson task, then download or submit your work.',
  steps: {
    photo: {
      intro: { title: 'Photo workspace', body: 'This is the raster editor, like Photoshop. Aia will show you where to click, one step at a time.' },
      layers: { title: 'Layers', body: 'Every part of the picture sits on its own layer. You can hide, move or delete a layer without touching the others.' },
      brush: { title: '1. Choose the Brush', body: 'Click the Brush tool (shortcut B).' },
      color: { title: '2. Pick a colour', body: 'Choose the paint colour here.' },
      paint: { title: '3. Paint on the canvas', body: 'Hold the mouse button and draw a stroke on the canvas.' },
      pen: { title: '4. Choose the Pen', body: 'Click the Pen tool (shortcut P). It draws precise outlines.' },
      penPoints: { title: '5. Place points', body: 'Click to place a point, drag for a curve. Click the first point to close the shape, Enter finishes.' },
      text: { title: '6. Choose Text', body: 'Click the Text tool (shortcut T).' },
      textPlace: { title: '7. Place the text', body: 'Click on the canvas and type your text.' },
      export: { title: '8. Save your work', body: 'Download the result as PNG, or submit it as your assignment.' },
    },
    vector: {
      intro: { title: 'Vector workspace', body: 'This is the vector editor, like Illustrator: shapes stay sharp at any size, which is what logos need. Aia will guide you step by step.' },
      rect: { title: '1. Choose the Rectangle', body: 'Click the Rectangle tool. Hold it to pick a square or a freehand rectangle.' },
      drawShape: { title: '2. Draw a shape', body: 'Drag on the artboard to draw the base shape of your logo.' },
      fill: { title: '3. Fill colour', body: 'Click here to change the fill colour of the selected shape. The square next to it is the outline (stroke).' },
      pen: { title: '4. Choose the Pen', body: 'Click the Path (Pen) tool. It draws any outline from points.' },
      penPoint: { title: '5. Place a point', body: 'Click on the artboard to place the first point. Drag to make a curve.' },
      penClose: { title: '6. Close the path', body: 'Keep adding points. Click the first point to close the shape, or double-click to finish an open line.' },
      text: { title: '7. Choose Text', body: 'Click the Text tool to add the name for your logo.' },
      textPlace: { title: '8. Place the text', body: 'Click on the artboard and type. The font and size are on the top bar.' },
      layers: { title: 'Layers', body: 'Keep the symbol and the text on separate layers so they are easy to edit later.' },
      export: { title: '9. Save your work', body: 'Download the result as SVG, or submit it as your assignment.' },
    },
  },
};

const KA: TourStrings = {
  guide: 'აიას გზამკვლევი',
  guideHint: 'ნაბიჯ-ნაბიჯ მინიშნებები: სად დააწკაპოთ შემდეგ',
  stepOf: (n, total) => `ნაბიჯი ${n} / ${total}`,
  next: 'შემდეგი ნაბიჯი',
  back: 'უკან',
  finish: 'დასრულება',
  restart: 'თავიდან დაწყება',
  close: 'გზამკვლევის დახურვა',
  task: 'თქვენი დავალება გაკვეთილიდან',
  orClick: 'გააკეთეთ რედაქტორში, ან დააჭირეთ „შემდეგ ნაბიჯს“.',
  notVisible: 'ეს პანელი ვიწრო ეკრანზე დამალულია. გააფართოეთ ფანჯარა ან ჩართეთ სრული ეკრანი.',
  doneTitle: 'ყოჩაღ!',
  doneBody: 'ძირითადი ინსტრუმენტები უკვე იცით. დაასრულეთ გაკვეთილის დავალება, შემდეგ ჩამოტვირთეთ ან ჩააბარეთ ნამუშევარი.',
  steps: {
    photo: {
      intro: { title: 'ფოტო სამუშაო სივრცე', body: 'ეს რასტრული რედაქტორია, Photoshop-ის მსგავსი. აია ნაბიჯ-ნაბიჯ გაჩვენებთ, სად დააწკაპოთ.' },
      layers: { title: 'ფენები', body: 'სურათის ყოველი ნაწილი ცალკე ფენაზეა. ფენის დამალვა, გადატანა ან წაშლა სხვებს არ ეხება.' },
      brush: { title: '1. აირჩიეთ ფუნჯი', body: 'დააწკაპეთ ფუნჯის ინსტრუმენტს (მალსახმობი B).' },
      color: { title: '2. აირჩიეთ ფერი', body: 'აქ აირჩიეთ საღებავის ფერი.' },
      paint: { title: '3. დახატეთ ტილოზე', body: 'დააჭირეთ თაგვის ღილაკს და გაავლეთ ხაზი ტილოზე.' },
      pen: { title: '4. აირჩიეთ კალამი', body: 'დააწკაპეთ კალმის ინსტრუმენტს (მალსახმობი P). ის ზუსტ კონტურებს ხატავს.' },
      penPoints: { title: '5. დასვით წერტილები', body: 'დააწკაპეთ წერტილის დასასმელად, გადაათრიეთ მრუდისთვის. ფიგურის დასახურად დააწკაპეთ პირველ წერტილზე, Enter ასრულებს.' },
      text: { title: '6. აირჩიეთ ტექსტი', body: 'დააწკაპეთ ტექსტის ინსტრუმენტს (მალსახმობი T).' },
      textPlace: { title: '7. ჩასვით ტექსტი', body: 'დააწკაპეთ ტილოზე და აკრიფეთ ტექსტი.' },
      export: { title: '8. შეინახეთ ნამუშევარი', body: 'ჩამოტვირთეთ შედეგი PNG-ად ან ჩააბარეთ დავალებად.' },
    },
    vector: {
      intro: { title: 'ვექტორული სამუშაო სივრცე', body: 'ეს ვექტორული რედაქტორია, Illustrator-ის მსგავსი: ფიგურები ნებისმიერ ზომაზე მკვეთრი რჩება, რაც ლოგოს სჭირდება. აია ნაბიჯ-ნაბიჯ გაგიძღვებათ.' },
      rect: { title: '1. აირჩიეთ მართკუთხედი', body: 'დააწკაპეთ მართკუთხედის ინსტრუმენტს. ხანგრძლივი დაჭერით აირჩევთ კვადრატს ან თავისუფალ მართკუთხედს.' },
      drawShape: { title: '2. დახატეთ ფიგურა', body: 'არტბორდზე გადაათრიეთ თაგვი და დახატეთ ლოგოს საბაზისო ფიგურა.' },
      fill: { title: '3. შევსების ფერი', body: 'აქ დააწკაპეთ მონიშნული ფიგურის შევსების ფერის შესაცვლელად. გვერდით კვადრატი კონტურის (stroke) ფერია.' },
      pen: { title: '4. აირჩიეთ კალამი', body: 'დააწკაპეთ კონტურის (კალმის) ინსტრუმენტს. ის წერტილებით ნებისმიერ ფორმას ხატავს.' },
      penPoint: { title: '5. დასვით წერტილი', body: 'დააწკაპეთ არტბორდზე პირველი წერტილის დასასმელად. გადათრევით მრუდი გამოვა.' },
      penClose: { title: '6. დახურეთ კონტური', body: 'განაგრძეთ წერტილების დასმა. ფიგურის დასახურად დააწკაპეთ პირველ წერტილზე, ღია ხაზის დასასრულებლად კი ორჯერ დააწკაპეთ.' },
      text: { title: '7. აირჩიეთ ტექსტი', body: 'დააწკაპეთ ტექსტის ინსტრუმენტს ლოგოს სახელის დასამატებლად.' },
      textPlace: { title: '8. ჩასვით ტექსტი', body: 'დააწკაპეთ არტბორდზე და აკრიფეთ. შრიფტი და ზომა ზედა ზოლზეა.' },
      layers: { title: 'ფენები', body: 'სიმბოლო და ტექსტი ცალ-ცალკე ფენებზე შეინახეთ, რომ მერე ადვილად შეცვალოთ.' },
      export: { title: '9. შეინახეთ ნამუშევარი', body: 'ჩამოტვირთეთ შედეგი SVG-ად ან ჩააბარეთ დავალებად.' },
    },
  },
};

export function tourStrings(locale: string): TourStrings {
  return locale === 'ka' ? KA : EN;
}
