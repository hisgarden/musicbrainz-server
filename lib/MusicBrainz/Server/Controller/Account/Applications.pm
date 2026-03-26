package MusicBrainz::Server::Controller::Account::Applications;
use Moose;
use MooseX::MethodAttributes;

extends 'MusicBrainz::Server::Controller';

use namespace::autoclean;
use MusicBrainz::Server::ControllerUtils::JSON qw( serialize_pager );
use MusicBrainz::Server::Entity::Util::JSON qw( to_json_array );
use MusicBrainz::Server::Translation qw( l );

sub applications : Path('/account/applications') RequireAuth RequireSSL
{
    my ($self, $c) = @_;

    my $tokens = $self->_load_paged($c, sub {
        my ($tokens, $hits) = $c->model('EditorOAuthToken')->find_granted_by_editor($c->user->id, shift, shift);
        return ($tokens, $hits);
    }, prefix => 'tokens_');
    $c->model('Application')->load(@$tokens);

    my $applications = $self->_load_paged($c, sub {
        my ($applications, $hits) = $c->model('Application')->find_by_owner($c->user->id, shift, shift);
        return ($applications, $hits);
    }, prefix => 'apps_');

    $c->stash(
        current_view => 'Node',
        component_path => 'account/applications/ApplicationList',
        component_props => {
            applications => to_json_array($applications),
            appsPager => serialize_pager($c->stash->{apps_pager}),
            tokens => to_json_array($tokens),
            tokensPager => serialize_pager($c->stash->{tokens_pager}),
        },
    );
}

sub revoke_application_access : Path('/account/applications/revoke-access') Args(2) RequireAuth DenyWhenReadonly SecureForm
{
    my ($self, $c, $application_id, $scope) = @_;

    my $form = $c->form( form => 'Confirm' );

    my $token_exists = $c->model('EditorOAuthToken')->check_granted_token(
        $c->user->id,
        $application_id,
        $scope,
    );
    $c->detach(
        '/error_404',
        [ l('There is no OAuth token with these parameters.') ],
    ) unless $token_exists;

    my $application = $c->model('Application')->get_by_id($application_id);
    my $permissions =
        MusicBrainz::Server::Entity::EditorOAuthToken->permissions($scope);

    if ($c->form_posted_and_valid($form)) {
        if ($form->field('cancel')->input) {
            $c->response->redirect($c->uri_for_action('/account/applications/applications'));
            $c->detach;
        } else {
            $c->model('MB')->with_transaction(sub {
                $c->model('EditorOAuthToken')->revoke_access($c->user->id, $application_id, $scope);
            });
            $c->response->redirect($c->uri_for_action('/account/applications/applications'));
            $c->detach;
        }
    } else {
        $c->stash(
            current_view => 'Node',
            component_path => 'account/applications/RevokeApplicationAccess',
            component_props => {
                application => $application->TO_JSON,
                form => $form->TO_JSON,
                permissions => $permissions,
            },
        );
        $c->detach;
    }
}

sub register_application : Path('/account/applications/register') RequireAuth RequireSSL DenyWhenReadonly SecureForm
{
    my ($self, $c) = @_;

    my $form = $c->form( form => 'Application' );
    if ($c->form_posted_and_valid($form)) {
        $c->model('MB')->with_transaction(sub {
            $c->model('Application')->insert({
                owner_id => $c->user->id,
                name => $form->field('name')->value,
                oauth_redirect_uri => $form->field('oauth_redirect_uri')->value,
            });
        });
        $c->response->redirect($c->uri_for_action('/account/applications/applications'));
        $c->detach;
    } else {
        $c->stash(
            current_view => 'Node',
            component_path => 'account/applications/RegisterApplication',
            component_props => {
                form => $form->TO_JSON,
            },
        );
        $c->detach;
    }
}

sub edit_application : Path('/account/applications/edit') Args(1) RequireAuth RequireSSL DenyWhenReadonly SecureForm
{
    my ($self, $c, $id) = @_;

    my $application = $c->model('Application')->get_by_id($id);
    $c->detach('/error_404')
        unless defined $application && $application->owner_id == $c->user->id;

    $c->stash( application => $application );

    my $form = $c->form( form => 'Application', init_object => $application );
    if ($c->form_posted_and_valid($form) && $form->field('oauth_type')->value eq $application->oauth_type) {
        $c->model('MB')->with_transaction(sub {
            $c->model('Application')->update($application->id, {
                name => $form->field('name')->value,
                oauth_redirect_uri => $form->field('oauth_redirect_uri')->value,
            });
        });
        $c->response->redirect($c->uri_for_action('/account/applications/applications'));
        $c->detach;
    } else {
        $form->field('oauth_type')->value($application->oauth_type),
        $c->stash(
            current_view => 'Node',
            component_path => 'account/applications/EditApplication',
            component_props => {
                form => $form->TO_JSON,
            },
        );
        $c->detach;
    }
}

sub remove_application : Path('/account/applications/remove') Args(1) RequireAuth RequireSSL DenyWhenReadonly SecureForm
{
    my ($self, $c, $id) = @_;

    my $application = $c->model('Application')->get_by_id($id);
    $c->detach('/error_404')
        unless defined $application && $application->owner_id == $c->user->id;

    my $form = $c->form( form => 'Confirm' );
    if ($c->form_posted_and_valid($form)) {
        if ($form->field('cancel')->input) {
            $c->response->redirect($c->uri_for_action('/account/applications/applications'));
            $c->detach;
        } else {
            $c->model('MB')->with_transaction(sub {
                $c->model('Application')->delete($application->id);
            });
            $c->response->redirect($c->uri_for_action('/account/applications/applications'));
            $c->detach;
        }
    } else {
        $c->stash(
            current_view => 'Node',
            component_path => 'account/applications/RemoveApplication',
            component_props => {
                form => $form->TO_JSON,
            },
        );
        $c->detach;
    }
}

__PACKAGE__->meta->make_immutable;
1;

=head1 COPYRIGHT AND LICENSE

Copyright (C) 2010 MetaBrainz Foundation

This file is part of MusicBrainz, the open internet music database,
and is licensed under the GPL version 2, or (at your option) any
later version: http://www.gnu.org/licenses/gpl-2.0.txt

=cut
