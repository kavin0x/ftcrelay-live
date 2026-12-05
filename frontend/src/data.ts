export type Mentor={id:string;name:string;bio:string;subjects:string[];up:number;down:number;hours:number}
export type Session={id:string;mentor:string;date:string;mins:number;status:'verified'|'pending'|'rejected'}
export const plannedSessionMins=45
