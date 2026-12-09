/**
 * NEW-426: fields chosen while reviewing a new member request that travel with whichever call
 * approves it (verify, collect and verify, activate without payment). Only chosen fields are
 * present, so the request is unchanged when nothing was chosen.
 */
export interface ApprovalExtras {
  gymGender?: 'MALE' | 'FEMALE'
}
