export const unpackReview = row => ({...row,files:JSON.parse(row.files),feedback:JSON.parse(row.feedback)});

export function supportQueries(db: D1Database,userId: string,planId: string) {
  return [
    db.prepare('SELECT fee,currency FROM review_settings'),
    db.prepare('SELECT * FROM document_reviews WHERE plan_id=? ORDER BY created_at DESC,rowid DESC').bind(planId),
    db.prepare('SELECT message,reply FROM processing_enquiries WHERE plan_id=?').bind(planId)
  ];
}

export function supportData([terms,reviews,enquiry]: D1Result<unknown>[]) {
  return {terms:terms.results[0],reviews:reviews.results.map(unpackReview),enquiry:enquiry.results[0] ?? null};
}
