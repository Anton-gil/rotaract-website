/**
 * Sample sections for the report preview, until the editor exists. They use
 * every kind of text a report can have, and are long enough to show how the
 * sections flow from page to page.
 */
import type { ReportSection } from "./pdf.ts";

export function sampleSections(eventName: string): ReportSection[] {
  return [
    {
      title: "Introduction",
      body: `${eventName} was organised by the Rotaract Club of LICET as part of its work for the year 2026–27. The event brought together members of the club and students of the college for an afternoon of learning, discussion and service.

This is *sample text*. It shows how a finished report sits on the club's template: the fonts, the sizes, the spacing and the way sections flow from one page to the next. Writing the real report comes in the next part of the Report Studio.`,
    },
    {
      title: "Objectives",
      body: `- **To bring members together:** give first-year members a first look at how the club works and what it stands for.
- **To build practical skills:** let participants plan, lead and present, with seniors guiding each step.
- **To serve the community:** connect the event to a real need on and around the campus, and follow it up after the day.`,
    },
    {
      title: "Event proceedings",
      body: `The event began with a welcome address by the chairpersons, who introduced the theme and explained the plan for the day. Participants were divided into small teams, each led by a member of the board.

### First session
The first session set out the problem each team would work on. Teams spent forty minutes discussing ideas, sketching plans and preparing a short presentation. Board members moved between the tables to answer questions and keep time, and the faculty coordinator joined each team for a few minutes.

### Second session
Each team presented its plan in five minutes, followed by questions from the judges and the audience. The judges scored the presentations on clarity, originality and how practical each plan was. The scores were close, and the judges took a few minutes to agree on the results.

The event closed with a vote of thanks to the participants, the judges, the faculty coordinator and the college management for their support.`,
    },
    {
      title: "Key highlights",
      body: `- **Strong first-year turnout:** most participants were attending a club event for the first time.
- **Practical outcomes:** two of the plans will be taken forward as club projects this year.
- **Teamwork across years:** seniors and juniors worked side by side in every team.`,
    },
    {
      title: "Conclusion",
      body: `${eventName} met its objectives and gave participants a hands-on experience of what the club does. The club thanks everyone who took part and looks forward to building on these ideas in the coming months.`,
    },
  ];
}
