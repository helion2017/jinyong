import { Link } from 'react-router-dom';
import { ErrorView } from '../components/StatusView';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('页面不存在');
  return (
    <div className="container">
      <ErrorView message="这一页不在书里。">
        <Link className="btn btn-primary" to="/">
          返回书架
        </Link>
      </ErrorView>
    </div>
  );
}
