import { useState } from "react";

import { BookDetailDialog } from "@/components/book-detail-dialog";
import { OpacLinks } from "@/components/opac-links";
import { libraryLabel, listLabel } from "@/utils/book-labels";
import { isActivationKey } from "@/utils/is-activation-key";

import { formatLearningPathCreatedAt } from "../utils/format-learning-path-created-at";

import type { LearningPath, LearningPathBook } from "@/types/api";
import type { JSX } from "react";

type Props = {
  readonly learningPath: LearningPath;
};

export function LearningPathResult({ learningPath }: Props): JSX.Element {
  const [selectedBook, setSelectedBook] = useState<LearningPathBook | null>(null);

  return (
    <div className="view">
      <header className="view compact">
        <h2>{learningPath.topic}</h2>
        <p className="status">
          作成日時：
          <time dateTime={learningPath.createdAt}>{formatLearningPathCreatedAt(learningPath.createdAt)}</time>
        </p>
      </header>
      <p className="book-panel__desc">{learningPath.overview}</p>
      {learningPath.stages.map((stage, stageIndex) => (
        <section key={stageIndex} className="view">
          <h3>
            {stageIndex + 1}. {stage.title}
          </h3>
          <p className="status">{stage.goal}</p>
          <div className="result-list">
            {stage.books.map((book, bookIndex) => (
              <article
                key={book.bookmeterUrl}
                className="result-row"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedBook(book)}
                onKeyDown={(event) => {
                  if (event.target === event.currentTarget && isActivationKey(event)) {
                    event.preventDefault();
                    setSelectedBook(book);
                  }
                }}
              >
                <span>{bookIndex + 1}</span>
                <div>
                  <h4>{book.title}</h4>
                  <p>
                    {book.author} / {listLabel(book)} / {libraryLabel(book)}
                  </p>
                  <p className="learning-path-reason">{book.reason}</p>
                </div>
                <div className="result-row__actions">
                  <OpacLinks book={book} stopPropagation />
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      {learningPath.gaps.length > 0 ? (
        <section className="view">
          <h3>リストで不足している内容</h3>
          {learningPath.gaps.map((gap, index) => (
            <p key={index} className="book-panel__desc">
              {gap}
            </p>
          ))}
        </section>
      ) : null}
      <p className="status">
        {learningPath.planner.label}（{learningPath.planner.modelId}）が作成しました。
      </p>
      {selectedBook ? (
        <BookDetailDialog
          book={selectedBook}
          reasons={[selectedBook.reason]}
          titleId="learning-path-book-title"
          onClose={() => setSelectedBook(null)}
        />
      ) : null}
    </div>
  );
}
