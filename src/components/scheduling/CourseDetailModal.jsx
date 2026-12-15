import ScheduledInstructors from "./ScheduledInstructors";
import Modal from '../shared/Modal';

const CourseDetailModal = ({ item, pattern, room, building, onClose, onShowContactCard }) => {
  if (!item) return null;

  return (
    <Modal
      isOpen={!!item}
      onClose={onClose}
      size="md"
      title={[item.Course || "Course", item.Section && "Sec " + item.Section].filter(Boolean).join(" · ")}
      bodyClassName="p-4"
      footer={
        <button type="button" onClick={onClose} className="btn-secondary-sm">
          Close
        </button>
      }
    >
      <div className="space-y-3">
        {item?.Title || item?.['Course Title'] ? (
            <div className="text-gray-800">{item?.Title || item?.['Course Title']}</div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-gray-500">Instructor</div>
              <div className="text-baylor-green">
                <ScheduledInstructors item={item} onShowContactCard={onShowContactCard} />
              </div>
            </div>
            <div>
              <div className="text-xs text-gray-500">Meeting Pattern</div>
              <div className="text-gray-800">{pattern || item?.Day || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500">Time</div>
              <div className="text-gray-800">{item?.['Start Time']} – {item?.['End Time']}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500">Room</div>
              <div className="text-gray-800">{room || item?.Room || '—'}</div>
              {building ? (
                <div className="text-xs text-gray-500">{building}</div>
              ) : null}
            </div>

            {item?.CRN ? (
              <div>
                <div className="text-xs text-gray-500">CRN</div>
                <div className="text-gray-800">{item.CRN}</div>
              </div>
            ) : null}

            {item?.Enrollment != null || item?.Cap != null ? (
              <div>
                <div className="text-xs text-gray-500">Enrollment</div>
                <div className="text-gray-800">
                  {item?.Enrollment ?? '—'}
                  {item?.Cap != null ? ` / ${item.Cap}` : ''}
                </div>
              </div>
            ) : null}
          </div>

        {item?.Notes ? (
          <div className="mt-2">
            <div className="text-xs text-gray-500">Notes</div>
            <div className="text-gray-800 whitespace-pre-wrap">{item.Notes}</div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

export default CourseDetailModal;

